import WebSocket from 'ws';

const base = process.argv[2];
if (!base) {
  console.error('Usage: npm run test:live -- https://YOUR_DEPLOYED_HOST');
  process.exit(1);
}
const origin = new URL(base);
if (!['http:', 'https:'].includes(origin.protocol)) throw new Error('Expected an HTTP(S) URL');
origin.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
origin.pathname = '/ws';
origin.search = '?matchId=demo';
const sockets = [];
const received = Array.from({ length: 50 }, () => new Map());
const startedAt = Date.now();
const deadline = startedAt + 30000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function connect(index, since) {
  const url = new URL(origin);
  if (since !== undefined) url.searchParams.set('since', String(since));
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    sockets.push(ws);
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ball' && Number.isInteger(msg.seq)) received[index].set(msg.seq, Date.now());
      } catch { /* Ignore non-JSON frames. */ }
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

try {
  await Promise.all(Array.from({ length: 50 }, (_, index) => connect(index)));
  const barrier = Date.now();
  let common = [];
  while (Date.now() < deadline) {
    common = [...received[0]].filter(([seq, at]) => at >= barrier && received.every((client) => client.has(seq))).map(([seq]) => seq).sort((a, b) => a - b);
    if (common.length >= 2) break;
    await wait(100);
  }
  if (common.length < 2) throw new Error('Two live balls did not reach all 50 clients before the timeout');
  const spreads = common.map((seq) => {
    const times = received.map((client) => client.get(seq));
    return Math.max(...times) - Math.min(...times);
  });
  if (spreads.some((spread) => spread >= 1000)) throw new Error(`Fan-out spread exceeded 1 second: ${spreads.join(', ')} ms`);

  const checkpoint = common.at(-1);
  sockets[0].close();
  const replayDeadline = Date.now() + 20000;
  let missed = [];
  while (Date.now() < replayDeadline) {
    missed = [...received[1].keys()].filter((seq) => seq > checkpoint).sort((a, b) => a - b);
    if (missed.length >= 2) break;
    await wait(100);
  }
  if (missed.length < 2) throw new Error('Not enough new balls arrived while the client was disconnected');
  received[0].clear();
  await connect(0, checkpoint);
  while (Date.now() < replayDeadline && !missed.every((seq) => received[0].has(seq))) await wait(100);
  const replay = [...received[0].keys()];
  if (!missed.every((seq, i) => replay[i] === seq)) throw new Error(`Replay mismatch: expected ${missed.join(', ')}, received ${replay.join(', ')}`);
  console.log(JSON.stringify({ clients: 50, observedBalls: common, fanoutSpreadMs: spreads, replayed: missed, note: 'Fan-out spread measures arrival differences on this test machine, not absolute server-to-client latency.' }, null, 2));
} finally {
  for (const ws of sockets) ws.terminate();
}
