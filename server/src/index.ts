import { createKrikbuzzServer } from './app.js';

async function main() {
  const ctx = await createKrikbuzzServer();
  const { port } = await ctx.start();

  console.log(
    `[Krikbuzz Live] instance=${ctx.config.instanceId} listening on http://localhost:${port} ` +
      `(storage=${ctx.store.driver}, bus=${ctx.bus.mode}, simulator=${ctx.config.simulatorEnabled ? `${ctx.config.simulatorIntervalMs}ms` : 'off'}, ` +
      `ai=${ctx.llm.isConfigured ? 'external-llm' : 'grounded-local'})`
  );

  const shutdown = async (signal: string) => {
    console.log(`\n[Krikbuzz Live] Received ${signal}, shutting down gracefully...`);
    await ctx.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[Krikbuzz Live] Fatal startup error:', err);
  process.exit(1);
});
