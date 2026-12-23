import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createKrikbuzzServer, KrikbuzzAppContext } from '../../src/app.js';

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('Realtime WebSocket 50-Client Fanout & Reconnect Replay', () => {
  let ctx: KrikbuzzAppContext | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = null;
    }
  });

  it('delivers every simulated ball to 50 concurrent WebSocket clients within < 1000ms', async () => {
    ctx = await createKrikbuzzServer({
      sqlitePath: ':memory:',
      simulatorEnabled: false,
      redisUrl: null,
    });
    const { port } = await ctx.start(0);

    const clients: WebSocket[] = [];
    const receivedByClient: Array<Array<{ seq: number; receivedAt: number }>> = Array.from(
      { length: 50 },
      () => []
    );

    await Promise.all(
      Array.from({ length: 50 }).map(async (_, idx) => {
        const ws = await connectWs(`ws://127.0.0.1:${port}/ws?matchId=demo`);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
          if (msg.type === 'ball' && typeof msg.seq === 'number') {
            receivedByClient[idx].push({ seq: msg.seq, receivedAt: Date.now() });
          }
        });
        clients.push(ws);
      })
    );

    const emittedAt: number[] = [];
    for (let i = 0; i < 3; i++) {
      emittedAt.push(Date.now());
      await ctx.simulator.simulateNextBall('demo');
    }

    // Wait briefly for all 50 sockets to drain
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      if (receivedByClient.every((arr) => arr.length >= 3)) break;
      await new Promise((r) => setTimeout(r, 15));
    }

    for (let idx = 0; idx < 50; idx++) {
      expect(receivedByClient[idx].map((x) => x.seq)).toEqual([1, 2, 3]);
      for (let bIdx = 0; bIdx < 3; bIdx++) {
        const latencyMs = receivedByClient[idx][bIdx].receivedAt - emittedAt[bIdx];
        expect(latencyMs).toBeLessThan(1000);
      }
    }

    for (const ws of clients) ws.close();
  });

  it('replays missed balls strictly in order before live ones on reconnect (?since=seq)', async () => {
    ctx = await createKrikbuzzServer({
      sqlitePath: ':memory:',
      simulatorEnabled: false,
      redisUrl: null,
    });
    const { port } = await ctx.start(0);

    // Emit initial 2 balls while client is online
    await ctx.simulator.simulateNextBall('demo'); // seq 1
    await ctx.simulator.simulateNextBall('demo'); // seq 2

    // Client disconnects at seq 2 and misses seq 3, 4, 5
    await ctx.simulator.simulateNextBall('demo'); // seq 3
    await ctx.simulator.simulateNextBall('demo'); // seq 4
    await ctx.simulator.simulateNextBall('demo'); // seq 5

    const ws = await connectWs(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    const seqs: number[] = [];
    let snapshotSeen = false;

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        seqs.push(msg.seq);
      } else if (msg.type === 'snapshot') {
        snapshotSeen = true;
      }
    });

    // Wait for replay of 3,4,5 + snapshot
    const waitReplay = Date.now() + 1000;
    while (Date.now() < waitReplay && (!snapshotSeen || seqs.length < 3)) {
      await new Promise((r) => setTimeout(r, 15));
    }

    // Now emit live ball seq 6
    await ctx.simulator.simulateNextBall('demo');

    const waitLive = Date.now() + 1000;
    while (Date.now() < waitLive && seqs.length < 4) {
      await new Promise((r) => setTimeout(r, 15));
    }

    expect(seqs).toEqual([3, 4, 5, 6]);
    ws.close();
  });

  it('keeps seq monotonically increasing when a fast match loops across cycles and never blocks ball delivery on slow AI', async () => {
    ctx = await createKrikbuzzServer({
      sqlitePath: ':memory:',
      simulatorEnabled: false,
      redisUrl: null,
    });
    const { port } = await ctx.start(0);

    // Mock a slow 600ms LLM completion to verify live ball delivery is never blocked
    const originalComplete = ctx.llm.complete.bind(ctx.llm);
    ctx.llm.complete = async () => {
      await new Promise((r) => setTimeout(r, 600));
      return { text: '1.1 fast delivery driven past cover.', provider: 'gemini' };
    };
    Object.defineProperty(ctx.llm, 'isConfigured', { get: () => true });

    const ws = await connectWs(`ws://127.0.0.1:${port}/ws?matchId=t5-blitz`);
    const ballTimes: number[] = [];
    const seqs: number[] = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        ballTimes.push(Date.now());
        seqs.push(msg.seq);
      }
    });

    const tStart = Date.now();
    await ctx.simulator.simulateNextBall('t5-blitz');

    const deadline = Date.now() + 500;
    while (Date.now() < deadline && seqs.length < 1) {
      await new Promise((r) => setTimeout(r, 10));
    }

    // Ball arrived well under the 600ms slow LLM delay!
    expect(seqs).toEqual([1]);
    expect(ballTimes[0] - tStart).toBeLessThan(350);

    // Reset match cycle and verify seq continues monotonically (seq 2, NOT reset to 1)
    await ctx.simulator.resetMatchCycle('t5-blitz');
    await ctx.simulator.simulateNextBall('t5-blitz');

    const deadline2 = Date.now() + 500;
    while (Date.now() < deadline2 && seqs.length < 2) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(seqs).toEqual([1, 2]);
    ctx.llm.complete = originalComplete;
    ws.close();
  });
});
