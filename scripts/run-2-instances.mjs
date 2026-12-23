import { spawn } from 'node:child_process';

console.log('Starting 2 local Krikbuzz Live instances (hub-1 on :3001, hub-2 on :3002)...');
console.log('Set REDIS_URL=redis://localhost:6379 to test live Redis Pub/Sub cross-instance fan-out.');

const env1 = { ...process.env, PORT: '3001', INSTANCE_ID: 'hub-1', SIMULATOR_ENABLED: 'true' };
const env2 = { ...process.env, PORT: '3002', INSTANCE_ID: 'hub-2', SIMULATOR_ENABLED: 'false' };

const p1 = spawn(process.execPath, ['--no-warnings', 'dist/server/src/index.js'], { env: env1, stdio: 'inherit' });
const p2 = spawn(process.execPath, ['--no-warnings', 'dist/server/src/index.js'], { env: env2, stdio: 'inherit' });

const shutdown = () => {
  p1.kill();
  p2.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
