import { Router } from 'express';
import { AppConfig } from '../config.js';
import { EventBus } from '../bus/eventBus.js';
import { Store } from '../db/store.js';
import { WebSocketHub } from '../realtime/wsHub.js';

export function createHealthRouter(config: AppConfig, store: Store, bus: EventBus, wsHub?: WebSocketHub): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      storage: store.driver,
      busMode: bus.mode,
      wsConnections: wsHub ? wsHub.getConnectedCount() : 0,
      timestamp: new Date().toISOString(),
    });
  });
  return router;
}
