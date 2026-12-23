import crypto from 'node:crypto';
import { AppConfig } from '../config.js';
import { EventBus } from '../bus/eventBus.js';
import { deriveMatchScorecard, formatOvers } from '../cricket/engine.js';
import { TEAM_BANGALORE_BLITZ, TEAM_INDIA_TITANS } from '../cricket/squads.js';
import { Store } from '../db/store.js';
import { BallEvent, MatchRecord, PlayerInfo, TeamInfo } from '../types.js';

export interface ExternalMatchSummary {
  id: string;
  name: string;
  series?: string;
  matchType: string;
  status: string;
  venue?: string;
  dateTimeGMT: string;
  ms: 'live' | 'fixture' | 'result' | 'unknown';
  teams: [string, string];
  shortNames: [string, string];
  logos: [string | null, string | null];
  scores: Array<{ inning: string; r: number; w: number; o: number }>;
  scoreText: [string, string];
  matchStarted: boolean;
  matchEnded: boolean;
}

export interface ExternalScorecardResponse {
  id: string;
  name: string;
  status: string;
  venue: string;
  matchType: string;
  teams: string[];
  score: Array<{ inning: string; r: number; w: number; o: number }>;
  scorecard: Array<{
    inning: string;
    batting: Array<{
      batsman: { id: string; name: string };
      dismissal?: string;
      'dismissal-text'?: string;
      r: number;
      b: number;
      '4s': number;
      '6s': number;
      sr: number;
    }>;
    bowling: Array<{
      bowler: { id: string; name: string };
      o: number;
      m: number;
      r: number;
      w: number;
      eco: number;
    }>;
    extras?: Record<string, number>;
  }>;
}

interface CricApiEnvelope<T> {
  apikey?: string;
  data?: T;
  status: 'success' | 'failure';
  reason?: string;
  info?: {
    hitsToday?: number;
    hitsUsed?: number;
    hitsLimit?: number;
  };
}

function parseTeamLabel(raw: string): { name: string; short: string } {
  const m = /^(.+?)\s*\[([A-Z0-9]+)\]\s*$/i.exec(raw.trim());
  if (m) {
    return { name: m[1].trim(), short: m[2].toUpperCase() };
  }
  const words = raw.trim().split(/\s+/);
  const short =
    words.length >= 2
      ? words
          .slice(0, 3)
          .map((w) => w[0])
          .join('')
          .toUpperCase()
      : raw.slice(0, 3).toUpperCase();
  return { name: raw.trim(), short };
}

function oversDecimalToLegalBalls(oversVal: number): number {
  const whole = Math.floor(oversVal);
  const frac = Math.round((oversVal - whole) * 10);
  return whole * 6 + Math.min(5, Math.max(0, frac));
}

function buildGenericSquad(teamPrefix: string, teamName: string): PlayerInfo[] {
  return Array.from({ length: 11 }).map((_, idx) => ({
    id: `${teamPrefix}-${idx + 1}`,
    name: `${teamName.slice(0, 3).toUpperCase()} Player ${idx + 1}`,
    shortName: `P${idx + 1}`,
    role: idx < 4 ? 'BAT' : idx < 7 ? 'AR' : 'BOWL',
    battingStyle: idx % 2 === 0 ? 'RHB' : 'LHB',
    bowlingStyle: idx >= 4 ? 'RM' : undefined,
  }));
}

export class CricApiService {
  private readonly apiKey: string | null;
  private readonly cacheTtlMs: number;
  private cachedList: {
    fetchedAt: number;
    matches: ExternalMatchSummary[];
    quota: { hitsToday?: number; hitsLimit?: number } | null;
  } | null = null;
  private scorecardCache = new Map<string, { fetchedAt: number; data: ExternalScorecardResponse }>();
  private trackedExternalIds = new Map<string, { externalId: string; localMatchId: string; lastOvers: [number, number]; lastRuns: [number, number]; lastWickets: [number, number] }>();
  private pollTimer: NodeJS.Timeout | null = null;

  constructor(config: AppConfig) {
    this.apiKey = config.cricApiKey;
    this.cacheTtlMs = config.cricApiCacheTtlMs;
  }

  get isEnabled(): boolean {
    return Boolean(this.apiKey);
  }

  async getMatches(forceRefresh = false): Promise<{
    enabled: boolean;
    cachedAt: string | null;
    quota: { hitsToday?: number; hitsLimit?: number } | null;
    matches: ExternalMatchSummary[];
    error?: string;
  }> {
    if (!this.apiKey) {
      return { enabled: false, cachedAt: null, quota: null, matches: [] };
    }

    const now = Date.now();
    if (!forceRefresh && this.cachedList && now - this.cachedList.fetchedAt < this.cacheTtlMs) {
      return {
        enabled: true,
        cachedAt: new Date(this.cachedList.fetchedAt).toISOString(),
        quota: this.cachedList.quota,
        matches: this.cachedList.matches,
      };
    }

    try {
      // Combine cricScore (broad live + today + upcoming fixtures) and currentMatches (detailed scores/venues)
      const [csRes, cmRes] = await Promise.all([
        fetch(`https://api.cricapi.com/v1/cricScore?apikey=${encodeURIComponent(this.apiKey)}`).then(
          (r) => r.json() as Promise<CricApiEnvelope<Array<Record<string, unknown>>>>
        ),
        fetch(`https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(this.apiKey)}&offset=0`).then(
          (r) => r.json() as Promise<CricApiEnvelope<Array<Record<string, unknown>>>>
        ),
      ]);

      if (csRes.status !== 'success' && cmRes.status !== 'success') {
        return {
          enabled: true,
          cachedAt: this.cachedList ? new Date(this.cachedList.fetchedAt).toISOString() : null,
          quota: this.cachedList?.quota ?? null,
          matches: this.cachedList?.matches ?? [],
          error: csRes.reason || cmRes.reason || 'CricAPI request failed',
        };
      }

      const byId = new Map<string, ExternalMatchSummary>();

      for (const m of cmRes.data || []) {
        const id = String(m.id);
        const teamsRaw = Array.isArray(m.teams) ? (m.teams as string[]) : ['Team A', 'Team B'];
        const tInfo = Array.isArray(m.teamInfo)
          ? (m.teamInfo as Array<{ name?: string; shortname?: string; img?: string }>)
          : [];
        const scores = Array.isArray(m.score)
          ? (m.score as Array<{ inning: string; r: number; w: number; o: number }>)
          : [];
        const started = Boolean(m.matchStarted);
        const ended = Boolean(m.matchEnded);
        const ms: ExternalMatchSummary['ms'] = started && !ended ? 'live' : ended ? 'result' : 'fixture';

        byId.set(id, {
          id,
          name: String(m.name || `${teamsRaw[0]} vs ${teamsRaw[1]}`),
          matchType: String(m.matchType || 't20').toUpperCase(),
          status: String(m.status || ''),
          venue: m.venue ? String(m.venue) : undefined,
          dateTimeGMT: String(m.dateTimeGMT || ''),
          ms,
          teams: [teamsRaw[0] || 'Team A', teamsRaw[1] || 'Team B'],
          shortNames: [
            tInfo[0]?.shortname || parseTeamLabel(teamsRaw[0] || 'TMA').short,
            tInfo[1]?.shortname || parseTeamLabel(teamsRaw[1] || 'TMB').short,
          ],
          logos: [tInfo[0]?.img || null, tInfo[1]?.img || null],
          scores,
          scoreText: [
            scores[0] ? `${scores[0].r}/${scores[0].w} (${scores[0].o})` : '',
            scores[1] ? `${scores[1].r}/${scores[1].w} (${scores[1].o})` : '',
          ],
          matchStarted: started,
          matchEnded: ended,
        });
      }

      for (const m of csRes.data || []) {
        const id = String(m.id);
        if (byId.has(id)) {
          const existing = byId.get(id)!;
          if (!existing.series && m.series) existing.series = String(m.series);
          continue;
        }
        const t1 = parseTeamLabel(String(m.t1 || 'Team A'));
        const t2 = parseTeamLabel(String(m.t2 || 'Team B'));
        const msRaw = String(m.ms || 'unknown');
        const ms: ExternalMatchSummary['ms'] =
          msRaw === 'live' || msRaw === 'fixture' || msRaw === 'result' ? msRaw : 'unknown';

        byId.set(id, {
          id,
          name: `${t1.name} vs ${t2.name}`,
          series: m.series ? String(m.series) : undefined,
          matchType: String(m.matchType || 'T20').toUpperCase() || 'CRICKET',
          status: String(m.status || ''),
          dateTimeGMT: String(m.dateTimeGMT || ''),
          ms,
          teams: [t1.name, t2.name],
          shortNames: [t1.short, t2.short],
          logos: [m.t1img ? String(m.t1img) : null, m.t2img ? String(m.t2img) : null],
          scores: [],
          scoreText: [String(m.t1s || ''), String(m.t2s || '')],
          matchStarted: ms === 'live' || ms === 'result',
          matchEnded: ms === 'result',
        });
      }

      const priority: Record<ExternalMatchSummary['ms'], number> = {
        live: 0,
        fixture: 1,
        result: 2,
        unknown: 3,
      };

      const matches = Array.from(byId.values()).sort((a, b) => {
        if (priority[a.ms] !== priority[b.ms]) return priority[a.ms] - priority[b.ms];
        return a.dateTimeGMT.localeCompare(b.dateTimeGMT);
      });

      const quota = cmRes.info || csRes.info || null;
      this.cachedList = {
        fetchedAt: now,
        matches,
        quota: quota ? { hitsToday: quota.hitsToday, hitsLimit: quota.hitsLimit } : null,
      };

      return {
        enabled: true,
        cachedAt: new Date(now).toISOString(),
        quota: this.cachedList.quota,
        matches,
      };
    } catch (err) {
      return {
        enabled: true,
        cachedAt: this.cachedList ? new Date(this.cachedList.fetchedAt).toISOString() : null,
        quota: this.cachedList?.quota ?? null,
        matches: this.cachedList?.matches ?? [],
        error: err instanceof Error ? err.message : 'Network error reaching CricAPI',
      };
    }
  }

  async getMatchScorecard(externalMatchId: string): Promise<{
    data: ExternalScorecardResponse | null;
    error?: string;
  }> {
    if (!this.apiKey) {
      return { data: null, error: 'CRICAPI_KEY is not configured' };
    }
    const now = Date.now();
    const cached = this.scorecardCache.get(externalMatchId);
    if (cached && now - cached.fetchedAt < 30_000) {
      return { data: cached.data };
    }

    try {
      const res = (await fetch(
        `https://api.cricapi.com/v1/match_scorecard?apikey=${encodeURIComponent(
          this.apiKey
        )}&id=${encodeURIComponent(externalMatchId)}`
      ).then((r) => r.json())) as CricApiEnvelope<ExternalScorecardResponse>;

      if (res.status !== 'success' || !res.data) {
        return { data: null, error: res.reason || 'Scorecard not yet available for this fixture' };
      }
      this.scorecardCache.set(externalMatchId, { fetchedAt: now, data: res.data });
      return { data: res.data };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Failed to fetch CricAPI scorecard' };
    }
  }

  async importMatchIntoHub(externalMatchId: string, store: Store, bus: EventBus): Promise<MatchRecord> {
    const listRes = await this.getMatches(false);
    const summary = listRes.matches.find((m) => m.id === externalMatchId);
    const scRes = await this.getMatchScorecard(externalMatchId);

    const teamAName = summary?.teams[0] || scRes.data?.teams?.[0] || 'Team A';
    const teamBName = summary?.teams[1] || scRes.data?.teams?.[1] || 'Team B';
    const shortA = summary?.shortNames[0] || parseTeamLabel(teamAName).short;
    const shortB = summary?.shortNames[1] || parseTeamLabel(teamBName).short;

    const localMatchId = `live-${externalMatchId.slice(0, 8)}`;
    const maxOvers = (summary?.matchType || scRes.data?.matchType || '').toLowerCase() === 'odi' ? 50 : 20;

    const teamA: TeamInfo = {
      ...TEAM_INDIA_TITANS,
      name: teamAName,
      shortName: shortA,
      squad: buildGenericSquad(shortA.toLowerCase(), teamAName),
    };
    const teamB: TeamInfo = {
      ...TEAM_BANGALORE_BLITZ,
      name: teamBName,
      shortName: shortB,
      squad: buildGenericSquad(shortB.toLowerCase(), teamBName),
    };

    const existing = await store.getMatchById(localMatchId);
    const matchRecord: MatchRecord = existing ?? {
      id: localMatchId,
      title: summary?.name || scRes.data?.name || `${teamAName} vs ${teamBName}`,
      venue: summary?.venue || scRes.data?.venue || 'International Stadium',
      format: (summary?.matchType || scRes.data?.matchType || 'T20').toUpperCase(),
      maxOvers,
      teamA,
      teamB,
      status: summary?.matchEnded ? 'completed' : 'live',
      currentCycle: 1,
      currentInnings: 1,
      lastSeq: 0,
      autoSimulate: false, // Never fake-simulate balls on a real imported CricAPI match!
      updatedAt: new Date().toISOString(),
    };

    await store.upsertMatchSeed(matchRecord);

    // If CricAPI already has score data, emit a synchronized score snapshot event into the local match
    const scores = scRes.data?.score || summary?.scores || [];
    if (scores.length > 0) {
      await this.syncScoreDelta(localMatchId, externalMatchId, scores, summary?.status || scRes.data?.status || '', store, bus);
    }

    this.trackedExternalIds.set(localMatchId, {
      externalId: externalMatchId,
      localMatchId,
      lastOvers: [scores[0]?.o ?? 0, scores[1]?.o ?? 0],
      lastRuns: [scores[0]?.r ?? 0, scores[1]?.r ?? 0],
      lastWickets: [scores[0]?.w ?? 0, scores[1]?.w ?? 0],
    });

    this.ensurePollerRunning(store, bus);
    return (await store.getMatchById(localMatchId))!;
  }

  private async syncScoreDelta(
    localMatchId: string,
    _externalMatchId: string,
    scores: Array<{ inning: string; r: number; w: number; o: number }>,
    statusText: string,
    store: Store,
    bus: EventBus
  ): Promise<void> {
    const match = await store.getMatchById(localMatchId);
    if (!match) return;
    const cycleBalls = await store.getCycleBalls(localMatchId, match.currentCycle);

    for (let idx = 0; idx < Math.min(2, scores.length); idx++) {
      const innNum = (idx + 1) as 1 | 2;
      const sc = scores[idx];
      const existingInnBalls = cycleBalls.filter((b) => b.innings === innNum);
      const currentRuns = existingInnBalls.reduce((sum, b) => sum + b.totalRuns, 0);
      const currentWickets = existingInnBalls.filter((b) => b.isWicket).length;
      const deltaRuns = Math.max(0, sc.r - currentRuns);
      const deltaWickets = Math.max(0, sc.w - currentWickets);
      const targetLegalBalls = oversDecimalToLegalBalls(sc.o);
      const currentLegalBalls = existingInnBalls.filter((b) => b.isLegal).length;

      if (deltaRuns === 0 && deltaWickets === 0 && targetLegalBalls <= currentLegalBalls) {
        continue;
      }

      const { ball, match: updatedMatch } = await store.insertBallTransactional(
        localMatchId,
        (nextSeq, latestMatch, latestCycleBalls) => {
          const derived = deriveMatchScorecard(latestMatch, latestCycleBalls);
          const ctx = derived.nextContext;
          const totalLegal = Math.max(currentLegalBalls + 1, targetLegalBalls);
          const overNum = Math.max(1, Math.ceil(totalLegal / 6));
          const ballInOver = ((totalLegal - 1) % 6) + 1;
          const batting = innNum === 1 ? latestMatch.teamA : latestMatch.teamB;
          const bowling = innNum === 1 ? latestMatch.teamB : latestMatch.teamA;

          const newBall: BallEvent = {
            id: crypto.randomUUID(),
            matchId: localMatchId,
            seq: nextSeq,
            cycle: latestMatch.currentCycle,
            innings: innNum,
            over: overNum,
            ballInOver,
            deliveryIndexInOver: ballInOver,
            isLegal: true,
            battingTeam: batting.name,
            bowlingTeam: bowling.name,
            strikerId: ctx?.striker.id || batting.squad[0].id,
            strikerName: ctx?.striker.name || batting.squad[0].name,
            nonStrikerId: ctx?.nonStriker.id || batting.squad[1].id,
            nonStrikerName: ctx?.nonStriker.name || batting.squad[1].name,
            bowlerId: ctx?.bowler.id || bowling.squad[8].id,
            bowlerName: ctx?.bowler.name || bowling.squad[8].name,
            runsOffBat: deltaRuns,
            extraType: null,
            extraRuns: 0,
            totalRuns: deltaRuns,
            isWicket: deltaWickets > 0,
            wicketType: deltaWickets > 0 ? 'caught' : null,
            dismissedPlayerId: deltaWickets > 0 ? ctx?.striker.id || batting.squad[0].id : null,
            dismissedPlayerName: deltaWickets > 0 ? ctx?.striker.name || batting.squad[0].name : null,
            shotType: 'live CricAPI update',
            ballSpeedKph: null,
            scoreRuns: sc.r,
            scoreWickets: sc.w,
            scoreLegalBalls: totalLegal,
            oversStr: formatOvers(totalLegal),
            commentary: `Live CricAPI sync (${sc.inning}): ${sc.r}/${sc.w} in ${sc.o} overs${statusText ? ` — ${statusText}` : ''}.`,
            commentarySource: 'grounded-local',
            createdAt: new Date().toISOString(),
          };

          return {
            ball: newBall,
            nextStatus: latestMatch.status,
            nextInnings: innNum,
            nextCycle: latestMatch.currentCycle,
          };
        }
      );

      const refreshedBalls = await store.getCycleBalls(localMatchId, updatedMatch.currentCycle);
      const { scorecard } = deriveMatchScorecard(updatedMatch, refreshedBalls);
      await bus.publish(localMatchId, {
        type: 'ball',
        matchId: localMatchId,
        seq: ball.seq,
        ball,
        scorecard,
      });
    }
  }

  private ensurePollerRunning(store: Store, bus: EventBus): void {
    if (this.pollTimer || !this.apiKey) return;
    // Safe 45-second polling interval for imported live matches to respect 100 hits/day free quota
    this.pollTimer = setInterval(() => {
      void this.pollTrackedMatches(store, bus);
    }, 45_000);
    this.pollTimer.unref?.();
  }

  private async pollTrackedMatches(store: Store, bus: EventBus): Promise<void> {
    for (const tracked of this.trackedExternalIds.values()) {
      const scRes = await this.getMatchScorecard(tracked.externalId);
      if (!scRes.data) continue;
      const scores = scRes.data.score || [];
      if (scores.length > 0) {
        await this.syncScoreDelta(
          tracked.localMatchId,
          tracked.externalId,
          scores,
          scRes.data.status || '',
          store,
          bus
        );
      }
    }
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
