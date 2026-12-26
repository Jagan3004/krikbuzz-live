import crypto from 'node:crypto';
import { LlmClient } from '../ai/llmClient.js';
import { buildInstantBallCommentary, generateGroundedBallCommentary } from '../ai/commentary.js';
import { generateInningsSummary } from '../ai/inningsSummary.js';
import { EventBus } from '../bus/eventBus.js';
import {
  deriveMatchScorecard,
  formatOvers,
  getBucketForRuns,
  scorePredictionBucket,
} from './engine.js';
import { Store } from '../db/store.js';
import {
  BallEvent,
  ExtraType,
  MatchRecord,
  PredictionBucket,
  WicketType,
} from '../types.js';

export interface SimulateBallOverride {
  runs?: number;
  extraType?: ExtraType;
  extraRuns?: number;
  isWicket?: boolean;
  wicketType?: WicketType;
  shotType?: string;
}

const SHOTS_BOUNDARY = ['cover drive', 'pull shot', 'lofted straight hit', 'flick off the pads', 'cut shot', 'slog sweep'];
const SHOTS_ROTATE = ['dab to third man', 'push into mid-on', 'nudge behind square', 'drive to deep cover', 'tuck off the hips'];
const WICKET_TYPES: Exclude<WicketType, null>[] = ['caught', 'bowled', 'lbw', 'caught', 'run_out', 'stumped'];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function rollDeliveryOutcome(
  overNumber: number,
  maxOvers: number,
  wickets: number,
  override?: SimulateBallOverride
): {
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  wicketType: WicketType;
  shotType: string | null;
  ballSpeedKph: number;
} {
  const speed = Number((128 + Math.random() * 19).toFixed(1));

  if (override && (override.runs !== undefined || override.extraType !== undefined || override.isWicket !== undefined)) {
    const extraType = override.extraType ?? null;
    const isWicket = Boolean(override.isWicket);
    const wicketType: WicketType = isWicket ? override.wicketType ?? 'caught' : null;
    const runsOffBat =
      extraType === 'WD' || extraType === 'B' || extraType === 'LB'
        ? 0
        : Math.max(0, Math.min(6, Number(override.runs ?? 0)));
    const extraRuns = extraType
      ? Math.max(1, Number(override.extraRuns ?? (extraType === 'B' || extraType === 'LB' ? Math.max(1, override.runs ?? 1) : 1)))
      : 0;
    return {
      runsOffBat,
      extraType,
      extraRuns,
      isWicket,
      wicketType,
      shotType: override.shotType ?? (runsOffBat >= 4 ? pickRandom(SHOTS_BOUNDARY) : pickRandom(SHOTS_ROTATE)),
      ballSpeedKph: speed,
    };
  }

  // Realistic T20 phase probabilities (death overs slightly higher scoring & wicket chance)
  const isDeath = overNumber >= Math.max(2, maxOvers - 3);
  const r = Math.random();

  if (r < 0.045) {
    return { runsOffBat: 0, extraType: 'WD', extraRuns: 1, isWicket: false, wicketType: null, shotType: null, ballSpeedKph: speed };
  }
  if (r < 0.062) {
    const batRuns = Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0;
    return {
      runsOffBat: batRuns,
      extraType: 'NB',
      extraRuns: 1,
      isWicket: false,
      wicketType: null,
      shotType: batRuns >= 4 ? pickRandom(SHOTS_BOUNDARY) : pickRandom(SHOTS_ROTATE),
      ballSpeedKph: speed,
    };
  }
  if (r < 0.075) {
    return { runsOffBat: 0, extraType: 'LB', extraRuns: 1, isWicket: false, wicketType: null, shotType: null, ballSpeedKph: speed };
  }

  const wicketProb = wickets >= 8 ? 0.08 : isDeath ? 0.085 : 0.058;
  if (r < 0.075 + wicketProb) {
    return {
      runsOffBat: 0,
      extraType: null,
      extraRuns: 0,
      isWicket: true,
      wicketType: pickRandom(WICKET_TYPES),
      shotType: 'mistimed loft',
      ballSpeedKph: speed,
    };
  }

  const outcomeRoll = Math.random();
  if (outcomeRoll < (isDeath ? 0.22 : 0.30)) {
    return { runsOffBat: 0, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, shotType: 'solid defense', ballSpeedKph: speed };
  }
  if (outcomeRoll < 0.62) {
    return { runsOffBat: 1, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, shotType: pickRandom(SHOTS_ROTATE), ballSpeedKph: speed };
  }
  if (outcomeRoll < 0.72) {
    return { runsOffBat: 2, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, shotType: pickRandom(SHOTS_ROTATE), ballSpeedKph: speed };
  }
  if (outcomeRoll < 0.75) {
    return { runsOffBat: 3, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, shotType: 'clip into deep square', ballSpeedKph: speed };
  }
  if (outcomeRoll < (isDeath ? 0.90 : 0.92)) {
    return { runsOffBat: 4, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, shotType: pickRandom(SHOTS_BOUNDARY), ballSpeedKph: speed };
  }
  return { runsOffBat: 6, extraType: null, extraRuns: 0, isWicket: false, wicketType: null, shotType: pickRandom(SHOTS_BOUNDARY), ballSpeedKph: speed };
}

export class MatchSimulatorService {
  private readonly store: Store;
  private readonly bus: EventBus;
  private readonly llm: LlmClient;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private inFlight = new Set<string>();

  constructor(store: Store, bus: EventBus, llm: LlmClient, intervalMs = 2500) {
    this.store = store;
    this.bus = bus;
    this.llm = llm;
    this.intervalMs = intervalMs;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tickAllAutoMatches();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tickAllAutoMatches(): Promise<void> {
    try {
      const matches = await this.store.listMatches();
      for (const m of matches) {
        if (m.autoSimulate) {
          await this.simulateNextBall(m.id);
        }
      }
    } catch {
      // Keep interval alive across transient tick errors
    }
  }

  async simulateNextBall(
    matchId: string,
    override?: SimulateBallOverride
  ): Promise<{ ball: BallEvent; scorecard: ReturnType<typeof deriveMatchScorecard>['scorecard'] }> {
    // Prevent re-entrant concurrent simulation for the same match on this node
    while (this.inFlight.has(matchId)) {
      await new Promise((r) => setTimeout(r, 15));
    }
    this.inFlight.add(matchId);

    try {
      // Check if current cycle already completed and needs to loop seamlessly on next ball
      const preMatch = await this.store.getMatchById(matchId);
      if (!preMatch) throw new Error(`Match ${matchId} not found`);

      if (preMatch.status === 'completed') {
        await this.store.updateMatchState(matchId, {
          status: 'live',
          currentCycle: preMatch.currentCycle + 1,
          currentInnings: 1,
        });
      }

      let previousCycleBalls: BallEvent[] = [];
      let completedInningsInfo = null as { innings: 1 | 2; overToScore: number } | null;
      let overCompletedInfo = null as { innings: 1 | 2; over: number } | null;

      const { ball, match: updatedMatch } = await this.store.insertBallTransactional(
        matchId,
        (nextSeq, match, cycleBalls) => {
          previousCycleBalls = cycleBalls;
          const derivedBefore = deriveMatchScorecard(match, cycleBalls);
          if (!derivedBefore.nextContext) {
            throw new Error('Match cycle is already completed');
          }

          const ctx = derivedBefore.nextContext;
          const rolled = rollDeliveryOutcome(ctx.over, match.maxOvers, ctx.currentWickets, override);
          const isLegal = rolled.extraType !== 'WD' && rolled.extraType !== 'NB';
          const totalRuns = rolled.runsOffBat + rolled.extraRuns;
          const nextLegalBalls = ctx.currentLegalBalls + (isLegal ? 1 : 0);
          const nextRuns = ctx.currentRuns + totalRuns;
          const nextWickets = ctx.currentWickets + (rolled.isWicket ? 1 : 0);
          const oversStr = formatOvers(nextLegalBalls);

          const baseBall: Omit<BallEvent, 'commentary' | 'commentarySource'> = {
            id: crypto.randomUUID(),
            matchId,
            seq: nextSeq,
            cycle: match.currentCycle,
            innings: ctx.innings,
            over: ctx.over,
            ballInOver: isLegal ? ((ctx.currentLegalBalls % 6) + 1) : ((ctx.currentLegalBalls % 6) + 1),
            deliveryIndexInOver: ctx.deliveryIndexInOver,
            isLegal,
            battingTeam: ctx.battingTeam.name,
            bowlingTeam: ctx.bowlingTeam.name,
            strikerId: ctx.striker.id,
            strikerName: ctx.striker.name,
            nonStrikerId: ctx.nonStriker.id,
            nonStrikerName: ctx.nonStriker.name,
            bowlerId: ctx.bowler.id,
            bowlerName: ctx.bowler.name,
            runsOffBat: rolled.runsOffBat,
            extraType: rolled.extraType,
            extraRuns: rolled.extraRuns,
            totalRuns,
            isWicket: rolled.isWicket,
            wicketType: rolled.wicketType,
            dismissedPlayerId: rolled.isWicket ? ctx.striker.id : null,
            dismissedPlayerName: rolled.isWicket ? ctx.striker.name : null,
            shotType: rolled.shotType,
            ballSpeedKph: rolled.ballSpeedKph,
            scoreRuns: nextRuns,
            scoreWickets: nextWickets,
            scoreLegalBalls: nextLegalBalls,
            oversStr,
            createdAt: new Date().toISOString(),
          };

          const commentary = buildInstantBallCommentary(baseBall);
          const fullBall: BallEvent = {
            ...baseBall,
            commentary,
            commentarySource: 'live',
          };

          const afterDerived = deriveMatchScorecard(match, [...cycleBalls, fullBall]);
          const inn1Finished = ctx.innings === 1 && afterDerived.innings1JustCompleted;
          const matchFinished = afterDerived.matchJustCompleted;

          if (isLegal && nextLegalBalls % 6 === 0) {
            overCompletedInfo = { innings: ctx.innings, over: ctx.over };
          }
          if (inn1Finished || matchFinished) {
            completedInningsInfo = { innings: ctx.innings, overToScore: ctx.over };
          }

          let nextStatus: MatchRecord['status'] = 'live';
          let nextInnings: 1 | 2 = ctx.innings;
          if (matchFinished) {
            nextStatus = 'completed';
            nextInnings = 2;
          } else if (inn1Finished) {
            nextStatus = 'innings_break';
            nextInnings = 2;
          }

          return {
            ball: fullBall,
            nextStatus,
            nextInnings,
            nextCycle: match.currentCycle,
          };
        }
      );

      const allCycleBalls = [...previousCycleBalls, ball];
      const existingSummaries = await this.store.getInningsSummaries(matchId, updatedMatch.currentCycle);
      const { scorecard } = deriveMatchScorecard(updatedMatch, allCycleBalls, existingSummaries);

      // Phase 1 (<5ms): Fan out ball immediately so live feed is NEVER blocked by AI
      await this.bus.publish(matchId, {
        type: 'ball',
        matchId,
        seq: ball.seq,
        ball,
        scorecard,
      });

      // Score predictions if an over or innings just completed
      const overToScore = overCompletedInfo || (completedInningsInfo ? { innings: completedInningsInfo.innings, over: completedInningsInfo.overToScore } : null);
      if (overToScore) {
        const overBalls = allCycleBalls.filter(
          (b) => b.innings === overToScore.innings && b.over === overToScore.over
        );
        const overRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
        const actualBucket: PredictionBucket = getBucketForRuns(overRuns);
        const scored = await this.store.scoreOverPredictions(
          matchId,
          updatedMatch.currentCycle,
          overToScore.innings,
          overToScore.over,
          overRuns,
          actualBucket,
          (predBucket) => scorePredictionBucket(predBucket, overRuns).points
        );
        if (scored.length > 0) {
          const leaderboard = await this.store.getLeaderboard(matchId);
          await this.bus.publish(matchId, {
            type: 'leaderboard',
            matchId,
            leaderboard,
          });
        }
      }

      // Phase 2 (Non-blocking async): Generate grounded AI one-line commentary & update store + WS
      void this.enrichBallCommentaryAsync(ball);

      // G2: Generate & broadcast 3-highlight AI Innings Summary when an innings finishes
      if (completedInningsInfo) {
        void this.publishInningsSummary(scorecard, completedInningsInfo.innings, allCycleBalls);
      }

      return { ball, scorecard };
    } finally {
      this.inFlight.delete(matchId);
    }
  }

  private async publishInningsSummary(scorecard: ReturnType<typeof deriveMatchScorecard>['scorecard'], innings: 1 | 2, balls: BallEvent[]): Promise<void> {
    try {
      const summary = await generateInningsSummary(scorecard, innings, balls, this.llm);
      await this.store.upsertInningsSummary(summary);
      await this.bus.publish(scorecard.matchId, { type: 'innings_summary', matchId: scorecard.matchId, summary });
    } catch (error) {
      console.error('[simulator] Innings summary failed:', error);
    }
  }

  private async enrichBallCommentaryAsync(ball: BallEvent): Promise<void> {
    try {
      const { commentary, source } = await generateGroundedBallCommentary(ball, this.llm);
      await this.store.updateBallCommentary(ball.matchId, ball.seq, commentary, source);
      if (source === 'ai' || commentary !== ball.commentary) {
        await this.bus.publish(ball.matchId, {
          type: 'commentary',
          matchId: ball.matchId,
          seq: ball.seq,
          commentary,
          commentarySource: source,
        });
      }
    } catch {
      // Never crash simulator loop on commentary enrichment errors
    }
  }

  async simulateMultipleBalls(matchId: string, count: number, override?: SimulateBallOverride) {
    const safeCount = Math.max(1, Math.min(120, count));
    const balls: BallEvent[] = [];
    let lastScorecard: ReturnType<typeof deriveMatchScorecard>['scorecard'] | null = null;
    for (let i = 0; i < safeCount; i++) {
      const res = await this.simulateNextBall(matchId, override);
      balls.push(res.ball);
      lastScorecard = res.scorecard;
    }
    return { balls, scorecard: lastScorecard! };
  }

  async resetMatchCycle(matchId: string): Promise<MatchRecord> {
    const match = await this.store.getMatchById(matchId);
    if (!match) throw new Error(`Match ${matchId} not found`);
    return this.store.updateMatchState(matchId, {
      status: 'live',
      currentCycle: match.currentCycle + 1,
      currentInnings: 1,
    });
  }
}
