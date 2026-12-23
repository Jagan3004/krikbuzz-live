import crypto from 'node:crypto';
import { AppConfig } from '../config.js';
import { EventBus } from '../bus/eventBus.js';
import { deriveMatchScorecard, formatOvers } from '../cricket/engine.js';
import { TEAM_BANGALORE_BLITZ, TEAM_INDIA_TITANS } from '../cricket/squads.js';
import { Store } from '../db/store.js';
import { BallEvent, MatchRecord, PlayerInfo, TeamInfo } from '../types.js';
import { ExternalMatchSummary, ExternalScorecardResponse } from './cricApiService.js';

interface DsFixture {
  id: number;
  status?: { type?: string; description?: string; period?: string };
  startTime?: string;
  league?: { name?: string };
  stage?: string;
  home?: { id?: number; name?: string; shortName?: string };
  away?: { id?: number; name?: string; shortName?: string };
  homeScore?: { current?: number; innings?: Record<string, { runs?: number; wickets?: number; overs?: number; runRate?: number }> };
  awayScore?: { current?: number; innings?: Record<string, { runs?: number; wickets?: number; overs?: number; runRate?: number }> };
  venue?: { name?: string; city?: string };
}

interface DsInningCard {
  inning?: string;
  battingSide?: string;
  battingTeam?: { name?: string; shortName?: string };
  bowlingTeam?: { name?: string; shortName?: string };
  runs?: number;
  wickets?: number;
  overs?: number;
  extras?: { total?: number; wides?: number; noBalls?: number; byes?: number; legByes?: number };
  batting?: Array<{
    batter?: { id?: number; name?: string; shortName?: string };
    state?: string;
    dismissal?: string | null;
    description?: string;
    runs?: number;
    balls?: number;
    fours?: number;
    sixes?: number;
    strikeRate?: number;
  }>;
  bowling?: Array<{
    bowler?: { id?: number; name?: string; shortName?: string };
    overs?: number;
    maidens?: number;
    runs?: number;
    wickets?: number;
    wides?: number;
    noBalls?: number;
    economy?: number;
  }>;
  currentBatter?: { batter?: { id?: number; name?: string } };
  currentBowler?: { bowler?: { id?: number; name?: string } };
}

function formatInningScores(f: DsFixture): [string, string] {
  const hInn = Object.values(f.homeScore?.innings || {});
  const aInn = Object.values(f.awayScore?.innings || {});
  const hText = hInn[0] ? `${hInn[0].runs ?? 0}/${hInn[0].wickets ?? 0} (${hInn[0].overs ?? 0})` : '';
  const aText = aInn[0] ? `${aInn[0].runs ?? 0}/${aInn[0].wickets ?? 0} (${aInn[0].overs ?? 0})` : '';
  return [hText, aText];
}

function oversDecimalToLegalBalls(oversVal: number): number {
  const whole = Math.floor(oversVal);
  const frac = Math.round((oversVal - whole) * 10);
  return whole * 6 + Math.min(5, Math.max(0, frac));
}

function mapDsFixture(f: DsFixture): ExternalMatchSummary & { provider: 'DataSportsAPI' } {
  const st = f.status?.type || 'notstarted';
  const ms: ExternalMatchSummary['ms'] =
    st === 'inprogress' ? 'live' : st === 'finished' ? 'result' : 'fixture';
  const homeName = f.home?.name || 'Home';
  const awayName = f.away?.name || 'Away';
  const homeShort = f.home?.shortName || homeName.slice(0, 3).toUpperCase();
  const awayShort = f.away?.shortName || awayName.slice(0, 3).toUpperCase();
  const scoreText = formatInningScores(f);

  const scores: Array<{ inning: string; r: number; w: number; o: number }> = [];
  for (const [k, v] of Object.entries(f.homeScore?.innings || {})) {
    scores.push({ inning: `${homeName} ${k}`, r: v.runs ?? 0, w: v.wickets ?? 0, o: v.overs ?? 0 });
  }
  for (const [k, v] of Object.entries(f.awayScore?.innings || {})) {
    scores.push({ inning: `${awayName} ${k}`, r: v.runs ?? 0, w: v.wickets ?? 0, o: v.overs ?? 0 });
  }

  return {
    id: `ds:${f.id}`,
    provider: 'DataSportsAPI',
    name: `${homeName} vs ${awayName}`,
    series: [f.league?.name, f.stage].filter(Boolean).join(' • ') || 'Cricket',
    matchType: f.league?.name?.includes('ODI') ? 'ODI' : 'T20',
    status: f.status?.description || (ms === 'live' ? 'In Progress' : ms === 'result' ? 'Ended' : 'Upcoming'),
    venue: [f.venue?.name, f.venue?.city].filter(Boolean).join(', ') || undefined,
    dateTimeGMT: (f.startTime || '').replace('Z', ''),
    ms,
    teams: [homeName, awayName],
    shortNames: [homeShort, awayShort],
    logos: [null, null],
    scores,
    scoreText,
    matchStarted: ms === 'live' || ms === 'result',
    matchEnded: ms === 'result',
  };
}

export class DataSportsService {
  private readonly apiKey: string | null;
  private readonly cacheTtlMs: number;
  private cachedList: { fetchedAt: number; matches: Array<ExternalMatchSummary & { provider: 'DataSportsAPI' }> } | null = null;
  private scorecardCache = new Map<string, { fetchedAt: number; data: ExternalScorecardResponse; rawInnings: DsInningCard[] }>();
  private tracked = new Map<string, { fixtureId: string; localMatchId: string }>();
  private pollTimer: NodeJS.Timeout | null = null;

  constructor(config: AppConfig) {
    this.apiKey = config.dataSportsApiKey;
    this.cacheTtlMs = config.dataSportsCacheTtlMs;
  }

  get isEnabled(): boolean {
    return Boolean(this.apiKey);
  }

  private get headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.apiKey}` };
  }

  async getMatches(forceRefresh = false): Promise<{
    enabled: boolean;
    matches: Array<ExternalMatchSummary & { provider: 'DataSportsAPI' }>;
    error?: string;
  }> {
    if (!this.apiKey) return { enabled: false, matches: [] };
    const now = Date.now();
    if (!forceRefresh && this.cachedList && now - this.cachedList.fetchedAt < this.cacheTtlMs) {
      return { enabled: true, matches: this.cachedList.matches };
    }

    const todayUtc = new Date().toISOString().slice(0, 10);
    try {
      const [liveRes, fixRes] = await Promise.all([
        fetch('https://api.datasportsapi.com/v2/livescores?sport=cricket', { headers: this.headers }).then(
          (r) => r.json() as Promise<{ data?: DsFixture[]; error?: { message?: string } }>
        ),
        fetch(`https://api.datasportsapi.com/v2/fixtures?date=${todayUtc}&sport=cricket`, {
          headers: this.headers,
        }).then((r) => r.json() as Promise<{ data?: DsFixture[]; error?: { message?: string } }>),
      ]);

      const byId = new Map<number, DsFixture>();
      for (const f of fixRes.data || []) byId.set(f.id, f);
      // Overwrite with freshest livescores payload for in-progress fixtures
      for (const f of liveRes.data || []) byId.set(f.id, f);

      const priority = { live: 0, fixture: 1, result: 2, unknown: 3 };
      const matches = Array.from(byId.values())
        .map(mapDsFixture)
        .sort((a, b) => priority[a.ms] - priority[b.ms] || a.dateTimeGMT.localeCompare(b.dateTimeGMT));

      this.cachedList = { fetchedAt: now, matches };
      return {
        enabled: true,
        matches,
        error: liveRes.error?.message || fixRes.error?.message,
      };
    } catch (err) {
      return {
        enabled: true,
        matches: this.cachedList?.matches ?? [],
        error: err instanceof Error ? err.message : 'Network error reaching DataSportsAPI',
      };
    }
  }

  async getScorecard(rawId: string): Promise<{
    data: ExternalScorecardResponse | null;
    rawInnings?: DsInningCard[];
    error?: string;
  }> {
    if (!this.apiKey) return { data: null, error: 'DATASPORTS_API_KEY is not configured' };
    const fixtureId = rawId.replace(/^ds:/, '');
    const now = Date.now();
    const cached = this.scorecardCache.get(fixtureId);
    if (cached && now - cached.fetchedAt < 12_000) {
      return { data: cached.data, rawInnings: cached.rawInnings };
    }

    try {
      const [fixJson, scJson] = await Promise.all([
        fetch(`https://api.datasportsapi.com/v2/fixtures/${encodeURIComponent(fixtureId)}`, {
          headers: this.headers,
        }).then((r) => r.json() as Promise<{ data?: DsFixture; error?: { message?: string } }>),
        fetch(`https://api.datasportsapi.com/v2/fixtures/${encodeURIComponent(fixtureId)}/scorecard`, {
          headers: this.headers,
        }).then((r) => r.json() as Promise<{ data?: { innings?: DsInningCard[] }; error?: { message?: string } }>),
      ]);

      if (!scJson.data?.innings) {
        return { data: null, error: scJson.error?.message || 'Scorecard unavailable for this fixture yet' };
      }

      const f = fixJson.data;
      const rawInnings = scJson.data.innings;
      const mapped: ExternalScorecardResponse = {
        id: `ds:${fixtureId}`,
        name: f ? `${f.home?.name || 'Home'} vs ${f.away?.name || 'Away'}` : `Fixture ${fixtureId}`,
        status: f?.status?.description || 'Live',
        venue: [f?.venue?.name, f?.venue?.city].filter(Boolean).join(', ') || 'Cricket Ground',
        matchType: f?.league?.name || 'T20',
        teams: [f?.home?.name || 'Home', f?.away?.name || 'Away'],
        score: rawInnings.map((inn) => ({
          inning: `${inn.battingTeam?.name || inn.inning || 'Innings'}`,
          r: inn.runs ?? 0,
          w: inn.wickets ?? 0,
          o: inn.overs ?? 0,
        })),
        scorecard: rawInnings.map((inn) => ({
          inning: `${inn.battingTeam?.name || inn.inning || 'Innings'} (${inn.runs ?? 0}/${inn.wickets ?? 0} in ${inn.overs ?? 0} ov)`,
          batting: (inn.batting || []).map((b) => ({
            batsman: { id: String(b.batter?.id ?? ''), name: b.batter?.name || 'Batter' },
            dismissal: b.dismissal || undefined,
            'dismissal-text': b.description || (b.state === 'batting' ? 'not out' : ''),
            r: b.runs ?? 0,
            b: b.balls ?? 0,
            '4s': b.fours ?? 0,
            '6s': b.sixes ?? 0,
            sr: b.strikeRate ?? 0,
          })),
          bowling: (inn.bowling || []).map((bw) => ({
            bowler: { id: String(bw.bowler?.id ?? ''), name: bw.bowler?.name || 'Bowler' },
            o: bw.overs ?? 0,
            m: bw.maidens ?? 0,
            r: bw.runs ?? 0,
            w: bw.wickets ?? 0,
            eco: bw.economy ?? 0,
          })),
          extras: inn.extras,
        })),
      };

      this.scorecardCache.set(fixtureId, { fetchedAt: now, data: mapped, rawInnings });
      return { data: mapped, rawInnings };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Failed to fetch DataSportsAPI scorecard' };
    }
  }

  async importMatchIntoHub(rawId: string, store: Store, bus: EventBus): Promise<MatchRecord> {
    const fixtureId = rawId.replace(/^ds:/, '');
    const listRes = await this.getMatches(false);
    const summary = listRes.matches.find((m) => m.id === `ds:${fixtureId}`);
    const scRes = await this.getScorecard(fixtureId);

    const teamAName = summary?.teams[0] || scRes.data?.teams[0] || 'Team A';
    const teamBName = summary?.teams[1] || scRes.data?.teams[1] || 'Team B';
    const shortA = summary?.shortNames[0] || teamAName.slice(0, 3).toUpperCase();
    const shortB = summary?.shortNames[1] || teamBName.slice(0, 3).toUpperCase();

    // Hydrate real players from scorecard/lineups if available
    const buildSquadFromInnings = (teamName: string, shortPrefix: string): PlayerInfo[] => {
      const players: PlayerInfo[] = [];
      for (const inn of scRes.rawInnings || []) {
        if (inn.battingTeam?.name === teamName) {
          for (const b of inn.batting || []) {
            if (b.batter?.name) {
              players.push({
                id: `ds-p-${b.batter.id || players.length}`,
                name: b.batter.name,
                shortName: b.batter.shortName || b.batter.name,
                role: 'BAT',
                battingStyle: 'RHB',
              });
            }
          }
        }
        if (inn.bowlingTeam?.name === teamName) {
          for (const bw of inn.bowling || []) {
            if (bw.bowler?.name && !players.some((p) => p.name === bw.bowler?.name)) {
              players.push({
                id: `ds-p-${bw.bowler.id || players.length}`,
                name: bw.bowler.name,
                shortName: bw.bowler.shortName || bw.bowler.name,
                role: 'BOWL',
                battingStyle: 'RHB',
                bowlingStyle: 'RM',
              });
            }
          }
        }
      }
      while (players.length < 11) {
        const i = players.length + 1;
        players.push({
          id: `${shortPrefix}-${i}`,
          name: `${shortPrefix} Player ${i}`,
          shortName: `P${i}`,
          role: i < 5 ? 'BAT' : 'BOWL',
          battingStyle: 'RHB',
        });
      }
      return players.slice(0, 11);
    };

    const localMatchId = `ds-${fixtureId}`;
    const existing = await store.getMatchById(localMatchId);
    const teamA: TeamInfo = {
      ...TEAM_INDIA_TITANS,
      name: teamAName,
      shortName: shortA,
      squad: buildSquadFromInnings(teamAName, shortA.toLowerCase()),
    };
    const teamB: TeamInfo = {
      ...TEAM_BANGALORE_BLITZ,
      name: teamBName,
      shortName: shortB,
      squad: buildSquadFromInnings(teamBName, shortB.toLowerCase()),
    };

    const record: MatchRecord = existing ?? {
      id: localMatchId,
      title: `${teamAName} vs ${teamBName}`,
      venue: summary?.venue || scRes.data?.venue || 'Cricket Ground',
      format: summary?.matchType || 'T20',
      maxOvers: 20,
      teamA,
      teamB,
      status: summary?.matchEnded ? 'completed' : 'live',
      currentCycle: 1,
      currentInnings: 1,
      lastSeq: 0,
      autoSimulate: false,
      updatedAt: new Date().toISOString(),
    };

    await store.upsertMatchSeed(record);
    if (scRes.rawInnings?.length) {
      await this.syncInningsDelta(localMatchId, scRes.rawInnings, scRes.data?.status || '', store, bus);
    }

    this.tracked.set(localMatchId, { fixtureId, localMatchId });
    this.ensurePoller(store, bus);
    return (await store.getMatchById(localMatchId))!;
  }

  private async syncInningsDelta(
    localMatchId: string,
    inningsList: DsInningCard[],
    statusText: string,
    store: Store,
    bus: EventBus
  ): Promise<void> {
    const match = await store.getMatchById(localMatchId);
    if (!match) return;
    const cycleBalls = await store.getCycleBalls(localMatchId, match.currentCycle);

    for (let idx = 0; idx < Math.min(2, inningsList.length); idx++) {
      const innNum = (idx + 1) as 1 | 2;
      const inn = inningsList[idx];
      const runs = inn.runs ?? 0;
      const wickets = inn.wickets ?? 0;
      const oversVal = inn.overs ?? 0;

      const existingInnBalls = cycleBalls.filter((b) => b.innings === innNum);
      const currentRuns = existingInnBalls.reduce((s, b) => s + b.totalRuns, 0);
      const currentWickets = existingInnBalls.filter((b) => b.isWicket).length;
      const currentLegal = existingInnBalls.filter((b) => b.isLegal).length;
      const targetLegal = oversDecimalToLegalBalls(oversVal);

      const deltaRuns = Math.max(0, runs - currentRuns);
      const deltaWickets = Math.max(0, wickets - currentWickets);
      if (deltaRuns === 0 && deltaWickets === 0 && targetLegal <= currentLegal) continue;

      const { ball, match: updatedMatch } = await store.insertBallTransactional(
        localMatchId,
        (nextSeq, latestMatch) => {
          const totalLegal = Math.max(currentLegal + 1, targetLegal);
          const overNum = Math.max(1, Math.ceil(totalLegal / 6));
          const ballInOver = ((totalLegal - 1) % 6) + 1;
          const batting = innNum === 1 ? latestMatch.teamA : latestMatch.teamB;
          const bowling = innNum === 1 ? latestMatch.teamB : latestMatch.teamA;

          const activeBatters = (inn.batting || []).filter((b) => b.state === 'batting');
          const strikerName = activeBatters[0]?.batter?.name || inn.currentBatter?.batter?.name || batting.squad[0].name;
          const nonStrikerName = activeBatters[1]?.batter?.name || batting.squad[1].name;
          const bowlerName = inn.currentBowler?.bowler?.name || inn.bowling?.[inn.bowling.length - 1]?.bowler?.name || bowling.squad[0].name;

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
            battingTeam: inn.battingTeam?.name || batting.name,
            bowlingTeam: inn.bowlingTeam?.name || bowling.name,
            strikerId: batting.squad.find((p) => p.name === strikerName)?.id || batting.squad[0].id,
            strikerName,
            nonStrikerId: batting.squad.find((p) => p.name === nonStrikerName)?.id || batting.squad[1].id,
            nonStrikerName,
            bowlerId: bowling.squad.find((p) => p.name === bowlerName)?.id || bowling.squad[0].id,
            bowlerName,
            runsOffBat: deltaRuns,
            extraType: null,
            extraRuns: 0,
            totalRuns: deltaRuns,
            isWicket: deltaWickets > 0,
            wicketType: deltaWickets > 0 ? 'caught' : null,
            dismissedPlayerId: deltaWickets > 0 ? batting.squad[0].id : null,
            dismissedPlayerName: deltaWickets > 0 ? strikerName : null,
            shotType: 'DataSportsAPI live update',
            ballSpeedKph: null,
            scoreRuns: runs,
            scoreWickets: wickets,
            scoreLegalBalls: totalLegal,
            oversStr: formatOvers(totalLegal),
            commentary: `Live (${inn.battingTeam?.name || batting.shortName}): ${runs}/${wickets} in ${oversVal} ov — ${strikerName} & ${nonStrikerName} vs ${bowlerName} (${statusText}).`,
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

  private ensurePoller(store: Store, bus: EventBus): void {
    if (this.pollTimer || !this.apiKey) return;
    this.pollTimer = setInterval(() => {
      void (async () => {
        for (const t of this.tracked.values()) {
          const sc = await this.getScorecard(t.fixtureId);
          if (sc.rawInnings?.length) {
            await this.syncInningsDelta(t.localMatchId, sc.rawInnings, sc.data?.status || '', store, bus);
          }
        }
      })();
    }, 15_000);
    this.pollTimer.unref?.();
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
