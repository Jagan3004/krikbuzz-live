import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import type { Redis as RedisClient } from 'ioredis';
import {
  BallEvent,
  ChatMessageRecord,
  CrowdDistribution,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchScorecard,
} from '../types.js';

const require = createRequire(import.meta.url);

export type HubEventPayload =
  | { type: 'ball'; matchId: string; seq: number; ball: BallEvent; scorecard: MatchScorecard }
  | { type: 'commentary'; matchId: string; seq: number; commentary: string; commentarySource: BallEvent['commentarySource'] }
  | { type: 'chat'; matchId: string; message: ChatMessageRecord }
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | { type: 'crowd'; matchId: string; crowd: CrowdDistribution }
  | { type: 'innings_summary'; matchId: string; summary: InningsSummaryRecord };

export interface BusEnvelope {
  originInstanceId: string;
  eventId: string;
  payload: HubEventPayload;
}

export interface EventBus {
  readonly mode: 'local' | 'redis';
  readonly instanceId: string;
  publish(matchId: string, payload: HubEventPayload): Promise<void>;
  subscribeAll(handler: (payload: HubEventPayload) => void): Promise<() => void>;
  close(): Promise<void>;
}

const CHANNEL_PREFIX = 'krikbuzz:events:';

export class LocalEventBus implements EventBus {
  readonly mode = 'local' as const;
  readonly instanceId: string;
  private emitter = new EventEmitter();

  constructor(instanceId: string) {
    this.instanceId = instanceId;
    this.emitter.setMaxListeners(100);
  }

  async publish(_matchId: string, payload: HubEventPayload): Promise<void> {
    this.emitter.emit('event', payload);
  }

  async subscribeAll(handler: (payload: HubEventPayload) => void): Promise<() => void> {
    this.emitter.on('event', handler);
    return () => {
      this.emitter.off('event', handler);
    };
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

export class RedisEventBus implements EventBus {
  readonly mode = 'redis' as const;
  readonly instanceId: string;
  private pub: RedisClient;
  private sub: RedisClient;
  private localEmitter = new EventEmitter();
  private handlers = new Set<(payload: HubEventPayload) => void>();

  constructor(redisUrl: string, instanceId: string) {
    this.instanceId = instanceId;
    const IORedis = require('ioredis');
    this.pub = new IORedis(redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });
    this.sub = new IORedis(redisUrl, { maxRetriesPerRequest: 3, enableReadyCheck: true });

    this.sub.on('pmessage', (_pattern: string, _channel: string, message: string) => {
      try {
        const envelope = JSON.parse(message) as BusEnvelope;
        // Local subscribers already received the event synchronously via localEmitter for sub-ms latency
        if (envelope.originInstanceId === this.instanceId) {
          return;
        }
        for (const h of this.handlers) {
          h(envelope.payload);
        }
      } catch {
        // Ignore malformed messages on bus
      }
    });
  }

  async init(): Promise<void> {
    await this.sub.psubscribe(`${CHANNEL_PREFIX}*`);
  }

  async publish(matchId: string, payload: HubEventPayload): Promise<void> {
    // Deliver locally right away (0ms hop) and fan out across cluster via Redis
    this.localEmitter.emit('event', payload);
    const envelope: BusEnvelope = {
      originInstanceId: this.instanceId,
      eventId: crypto.randomUUID(),
      payload,
    };
    await this.pub.publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(envelope));
  }

  async subscribeAll(handler: (payload: HubEventPayload) => void): Promise<() => void> {
    this.handlers.add(handler);
    this.localEmitter.on('event', handler);
    return () => {
      this.handlers.delete(handler);
      this.localEmitter.off('event', handler);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    this.localEmitter.removeAllListeners();
    await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
  }
}

export async function createEventBus(redisUrl: string | null, instanceId: string): Promise<EventBus> {
  if (!redisUrl) {
    return new LocalEventBus(instanceId);
  }
  const bus = new RedisEventBus(redisUrl, instanceId);
  await bus.init();
  return bus;
}
