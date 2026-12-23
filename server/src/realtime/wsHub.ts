import { IncomingMessage } from 'node:http';
import { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { EventBus, HubEventPayload } from '../bus/eventBus.js';
import { deriveMatchScorecard } from '../cricket/engine.js';
import { Store } from '../db/store.js';

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  state: 'REPLAYING' | 'LIVE';
  lastSentSeq: number;
  liveQueue: HubEventPayload[];
  isAlive: boolean;
}

export class WebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly store: Store;
  private readonly bus: EventBus;
  private readonly rooms = new Map<string, Set<ClientSession>>();
  private unsubscribeBus: (() => void) | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(httpServer: HttpServer, store: Store, bus: EventBus) {
    this.store = store;
    this.bus = bus;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req);
    });
  }

  async init(): Promise<void> {
    this.unsubscribeBus = await this.bus.subscribeAll((payload) => {
      this.handleBusEvent(payload);
    });

    this.heartbeatTimer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const client of room) {
          if (!client.isAlive) {
            client.ws.terminate();
            room.delete(client);
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref?.();
  }

  async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubscribeBus) {
      this.unsubscribeBus();
      this.unsubscribeBus = null;
    }
    for (const room of this.rooms.values()) {
      for (const client of room) {
        client.ws.close(1001, 'Server shutting down');
      }
      room.clear();
    }
    this.rooms.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }

  getConnectedCount(matchId?: string): number {
    if (matchId) return this.rooms.get(matchId)?.size ?? 0;
    let total = 0;
    for (const room of this.rooms.values()) total += room.size;
    return total;
  }

  private getOrCreateRoom(matchId: string): Set<ClientSession> {
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    return room;
  }

  private serializeBusEvent(payload: HubEventPayload): string {
    if (payload.type === 'ball') {
      // Top-level "type": "ball" and "seq": integer per required WS contract,
      // plus full ball attributes and live scorecard snapshot.
      return JSON.stringify({
        ...payload.ball,
        type: 'ball',
        seq: payload.seq,
        ball: payload.ball,
        scorecard: payload.scorecard,
      });
    }
    return JSON.stringify(payload);
  }

  private handleBusEvent(payload: HubEventPayload): void {
    const room = this.rooms.get(payload.matchId);
    if (!room || room.size === 0) return;

    // Serialize ONCE for all 50..10,000+ LIVE subscribers in the room
    let serializedLive: string | null = null;

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.state === 'REPLAYING') {
        client.liveQueue.push(payload);
        continue;
      }

      if (payload.type === 'ball') {
        if (payload.seq <= client.lastSentSeq) {
          continue; // Deduplicate already-replayed sequence numbers
        }
        client.lastSentSeq = payload.seq;
      }

      if (!serializedLive) {
        serializedLive = this.serializeBusEvent(payload);
      }
      client.ws.send(serializedLive);
    }
  }

  private async handleConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    const parsedUrl = new URL(req.url || '/ws', 'http://localhost');
    const matchId = parsedUrl.searchParams.get('matchId')?.trim() || 'demo';
    const sinceParam = parsedUrl.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam.trim() !== '';
    const parsedSince = hasSince ? Number.parseInt(sinceParam!, 10) : 0;
    const sinceSeq = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;

    const match = await this.store.getMatchById(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: 'error', error: `Match '${matchId}' not found` }));
      ws.close(4004, 'Match not found');
      return;
    }

    const session: ClientSession = {
      ws,
      matchId,
      state: 'REPLAYING',
      lastSentSeq: hasSince ? sinceSeq : match.lastSeq,
      liveQueue: [],
      isAlive: true,
    };

    const room = this.getOrCreateRoom(matchId);
    room.add(session);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('close', () => {
      room.delete(session);
      if (room.size === 0) {
        this.rooms.delete(matchId);
      }
    });

    ws.on('error', () => {
      room.delete(session);
    });

    try {
      // Allow client TCP '101 Switching Protocols' microtasks to attach message handlers cleanly
      // while session.liveQueue buffers any live balls emitted in the meantime.
      await new Promise((resolve) => setTimeout(resolve, 15));
      if (ws.readyState !== WebSocket.OPEN) return;

      // 1. If client passed ?since=<seq>, query missed balls from persistent store while liveQueue buffers concurrent events
      let replayedCount = 0;
      if (hasSince) {
        const missedBalls = await this.store.getBallsSince(matchId, sinceSeq);
        for (const ball of missedBalls) {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (ball.seq > session.lastSentSeq) {
            ws.send(
              JSON.stringify({
                ...ball,
                type: 'ball',
                seq: ball.seq,
                ball,
              })
            );
            session.lastSentSeq = ball.seq;
            replayedCount++;
          }
        }
      }

      // 2. Drain any live events buffered during replay: balls FIRST in ascending seq order, deduplicated
      const queuedBalls = session.liveQueue
        .filter((e): e is Extract<HubEventPayload, { type: 'ball' }> => e.type === 'ball')
        .sort((a, b) => a.seq - b.seq);
      const queuedOthers = session.liveQueue.filter((e) => e.type !== 'ball');
      session.liveQueue = [];

      for (const qb of queuedBalls) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (qb.seq > session.lastSentSeq) {
          ws.send(this.serializeBusEvent(qb));
          session.lastSentSeq = qb.seq;
          replayedCount++;
        }
      }

      // 3. Transition atomically to LIVE (in single-threaded JS event loop, no event is missed between step 2 & step 3!)
      session.state = 'LIVE';

      // 4. Send current snapshot + any deferred non-ball events (chat/leaderboard/commentary)
      if (ws.readyState === WebSocket.OPEN) {
        const [latestMatch, cycleBalls, summaries, leaderboard, recentChat] = await Promise.all([
          this.store.getMatchById(matchId),
          this.store.getCycleBalls(matchId, match.currentCycle),
          this.store.getInningsSummaries(matchId, match.currentCycle),
          this.store.getLeaderboard(matchId),
          this.store.getRecentChatMessages(matchId, 40),
        ]);
        if (latestMatch && ws.readyState === WebSocket.OPEN) {
          const { scorecard } = deriveMatchScorecard(latestMatch, cycleBalls, summaries);
          const crowd = scorecard.nextPredictable
            ? await this.store.getCrowdDistribution(
                matchId,
                latestMatch.currentCycle,
                scorecard.nextPredictable.innings,
                scorecard.nextPredictable.over
              )
            : null;
          ws.send(
            JSON.stringify({
              type: 'snapshot',
              matchId,
              replayedCount,
              lastSeq: session.lastSentSeq,
              scorecard,
              leaderboard,
              crowd,
              recentChat,
            })
          );
        }

        for (const other of queuedOthers) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(this.serializeBusEvent(other));
          }
        }
      }
    } catch {
      room.delete(session);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Failed to initialize WebSocket stream');
      }
    }
  }
}
