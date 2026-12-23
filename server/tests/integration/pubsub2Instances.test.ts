import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createKrikbuzzServer, KrikbuzzAppContext } from '../../src/app.js';
import { EventBus, HubEventPayload } from '../../src/bus/eventBus.js';

/**
 * Simulates a shared Redis Pub/Sub broker across 2 independent Krikbuzz Hub instances
 * so we verify G1 cross-instance fan-out deterministically without requiring a live Redis server.
 */
class SharedBrokerBus implements EventBus {
  readonly mode = 'redis' as const;
  readonly instanceId: string;
  private readonly broker: EventEmitter;

  constructor(instanceId: string, broker: EventEmitter) {
    this.instanceId = instanceId;
    this.broker = broker;
  }

  async publish(_matchId: string, payload: HubEventPayload): Promise<void> {
    this.broker.emit('pubsub', payload);
  }

  async subscribeAll(handler: (payload: HubEventPayload) => void): Promise<() => void> {
    this.broker.on('pubsub', handler);
    return () => this.broker.off('pubsub', handler);
  }

  async close(): Promise<void> {
    // Shared broker managed by test harness
  }
}

describe('G1 Multi-Instance Horizontal Pub/Sub Scaling', () => {
  let node1: KrikbuzzAppContext | null = null;
  let node2: KrikbuzzAppContext | null = null;

  afterEach(async () => {
    await node1?.close();
    await node2?.close();
    node1 = null;
    node2 = null;
  });

  it('fans out a ball simulated on Node 1 to a WebSocket client connected to Node 2', async () => {
    const sharedBroker = new EventEmitter();
    node1 = await createKrikbuzzServer(
      { instanceId: 'hub-1', sqlitePath: ':memory:', simulatorEnabled: false },
      new SharedBrokerBus('hub-1', sharedBroker)
    );
    node2 = await createKrikbuzzServer(
      { instanceId: 'hub-2', sqlitePath: ':memory:', simulatorEnabled: false },
      new SharedBrokerBus('hub-2', sharedBroker)
    );

    await node1.start(0);
    const { port: port2 } = await node2.start(0);

    const wsOnNode2 = new WebSocket(`ws://127.0.0.1:${port2}/ws?matchId=demo`);
    await new Promise<void>((resolve) => wsOnNode2.once('open', () => resolve()));

    const receivedSeqs: number[] = [];
    wsOnNode2.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        receivedSeqs.push(msg.seq);
      }
    });

    // Simulate ball on Node 1 -> fans out over Pub/Sub -> delivered by Node 2's WebSocket hub!
    await node1.simulator.simulateNextBall('demo');

    const deadline = Date.now() + 1000;
    while (Date.now() < deadline && receivedSeqs.length === 0) {
      await new Promise((r) => setTimeout(r, 15));
    }

    expect(receivedSeqs).toEqual([1]);
    wsOnNode2.close();
  });
});
