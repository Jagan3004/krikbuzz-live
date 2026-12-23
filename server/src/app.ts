import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { LlmClient } from './ai/llmClient.js';
import { SlidingWindowRateLimiter } from './ai/moderation.js';
import { createEventBus, EventBus } from './bus/eventBus.js';
import { AppConfig, loadConfig } from './config.js';
import { MatchSimulatorService } from './cricket/simulator.js';
import { createStore, Store } from './db/index.js';
import { CricApiService } from './external/cricApiService.js';
import { DataSportsService } from './external/dataSportsService.js';
import { WebSocketHub } from './realtime/wsHub.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createExternalMatchesRouter } from './routes/externalMatches.js';
import { createHealthRouter } from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createSimulateRouter } from './routes/simulate.js';

export interface KrikbuzzAppContext {
  app: express.Express;
  httpServer: http.Server;
  store: Store;
  bus: EventBus;
  wsHub: WebSocketHub;
  simulator: MatchSimulatorService;
  llm: LlmClient;
  config: AppConfig;
  start: (port?: number) => Promise<{ port: number }>;
  close: () => Promise<void>;
}

export async function createKrikbuzzServer(
  overrides?: Partial<AppConfig>,
  injectedBus?: EventBus
): Promise<KrikbuzzAppContext> {
  const config = loadConfig(overrides);
  const store = await createStore(config);
  const bus = injectedBus ?? (await createEventBus(config.redisUrl, config.instanceId));
  const llm = new LlmClient(config.llm);
  const rateLimiter = new SlidingWindowRateLimiter(5, 10_000);
  const simulator = new MatchSimulatorService(store, bus, llm, config.simulatorIntervalMs);
  const cricApi = new CricApiService(config);
  const dataSports = new DataSportsService(config);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const httpServer = http.createServer(app);
  const wsHub = new WebSocketHub(httpServer, store, bus);
  await wsHub.init();

  app.use('/api/health', createHealthRouter(config, store, bus, wsHub));
  app.use('/api/auth', createAuthRouter(store, config.jwtSecret));
  app.use('/api/matches', createMatchesRouter(store));
  app.use('/api/matches/:id/predictions', createPredictionsRouter(store, bus, config.jwtSecret));
  app.use('/api/matches/:id/chat', createChatRouter(store, bus, llm, config.jwtSecret, rateLimiter));
  app.use('/api/matches/:id/ask', createAskRouter(store, llm));
  app.use('/api/matches/:id/simulate', createSimulateRouter(store, simulator, config.jwtSecret));
  app.use('/api/external', createExternalMatchesRouter(cricApi, dataSports, store, bus, config.jwtSecret));

  // Serve built React PWA static assets when available
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidateDistDirs = [
    path.resolve(currentDir, '../../../client/dist'),
    path.resolve(currentDir, '../../../../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
  ];
  const clientDistDir = candidateDistDirs.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (clientDistDir) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // Fallback JSON 404 for unknown API routes
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  const start = async (portOverride?: number): Promise<{ port: number }> => {
    const targetPort = portOverride ?? config.port;
    await new Promise<void>((resolve) => {
      httpServer.listen(targetPort, () => resolve());
    });
    if (config.simulatorEnabled) {
      simulator.start();
    }
    const addr = httpServer.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;
    return { port: actualPort };
  };

  const close = async (): Promise<void> => {
    simulator.stop();
    cricApi.stop();
    dataSports.stop();
    await wsHub.close();
    if (!injectedBus) {
      await bus.close();
    }
    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
    await store.close();
  };

  return {
    app,
    httpServer,
    store,
    bus,
    wsHub,
    simulator,
    llm,
    config,
    start,
    close,
  };
}
