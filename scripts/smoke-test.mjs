import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

const tmpDb = path.join(process.cwd(), 'data', 'smoke-test.db');
const proc = spawn(process.execPath, ['--no-warnings', 'dist/server/src/index.js'], {
  env: { ...process.env, PORT: '3456', SQLITE_PATH: tmpDb, SIMULATOR_INTERVAL_MS: '1000' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let logs = '';
proc.stdout.on('data', (d) => {
  logs += d.toString();
});
proc.stderr.on('data', (d) => {
  logs += d.toString();
});

async function main() {
  try {
    for (let i = 0; i < 30; i++) {
      try {
        const r = await fetch('http://127.0.0.1:3456/api/health');
        if (r.ok) break;
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    const health = await (await fetch('http://127.0.0.1:3456/api/health')).json();
    const html = await (await fetch('http://127.0.0.1:3456/')).text();
    const manifest = await (await fetch('http://127.0.0.1:3456/manifest.webmanifest')).json();
    const sw = await fetch('http://127.0.0.1:3456/sw.js');

    const ws = new WebSocket('ws://127.0.0.1:3456/ws?matchId=demo&since=0');
    const balls = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'ball') balls.push(m.seq);
    });

    await new Promise((r) => setTimeout(r, 2600));
    ws.close();

    console.log(
      JSON.stringify(
        {
          healthStatus: health.status,
          hasHtmlRoot: html.includes('<div id="root">'),
          pwaName: manifest.short_name,
          swStatus: sw.status,
          autoSimulatedBallSeqs: balls,
        },
        null,
        2
      )
    );

    if (
      health.status !== 'ok' ||
      !html.includes('<div id="root">') ||
      sw.status !== 200 ||
      balls.length < 2
    ) {
      console.error('Smoke test failed:', logs);
      process.exitCode = 1;
    }
  } finally {
    proc.kill();
    await new Promise((r) => setTimeout(r, 250));
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.rmSync(tmpDb + suffix, { force: true });
      } catch {
        // ignore
      }
    }
  }
}

void main();
