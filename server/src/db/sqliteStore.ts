import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: typeof DatabaseSyncType };
import {
  BallEvent,
  ChatMessageRecord,
  CrowdDistribution,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  PredictionRecord,
  TeamInfo,
  UserPublic,
  UserRecord,
  UserRole,
} from '../types.js';
import { ConflictError, Store } from './store.js';
import { deriveMatchScorecard } from '../cricket/engine.js';

function mapUserPublic(row: Record<string, unknown>): UserPublic {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role as UserRole,
    createdAt: String(row.created_at),
  };
}

function mapMatch(row: Record<string, unknown>): MatchRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    venue: String(row.venue),
    format: String(row.format),
    maxOvers: Number(row.max_overs),
    teamA: JSON.parse(String(row.team_a_json)) as TeamInfo,
    teamB: JSON.parse(String(row.team_b_json)) as TeamInfo,
    status: row.status as MatchRecord['status'],
    currentCycle: Number(row.current_cycle),
    currentInnings: Number(row.current_innings) as 1 | 2,
    lastSeq: Number(row.last_seq),
    autoSimulate: Boolean(Number(row.auto_simulate)),
    updatedAt: String(row.updated_at),
  };
}

function mapBall(row: Record<string, unknown>): BallEvent {
  return {
    id: String(row.id),
    matchId: String(row.match_id),
    seq: Number(row.seq),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    deliveryIndexInOver: Number(row.delivery_index_in_over),
    isLegal: Boolean(Number(row.is_legal)),
    battingTeam: String(row.batting_team),
    bowlingTeam: String(row.bowling_team),
    strikerId: String(row.striker_id),
    strikerName: String(row.striker_name),
    nonStrikerId: String(row.non_striker_id),
    nonStrikerName: String(row.non_striker_name),
    bowlerId: String(row.bowler_id),
    bowlerName: String(row.bowler_name),
    runsOffBat: Number(row.runs_off_bat),
    extraType: (row.extra_type ? String(row.extra_type) : null) as BallEvent['extraType'],
    extraRuns: Number(row.extra_runs),
    totalRuns: Number(row.total_runs),
    isWicket: Boolean(Number(row.is_wicket)),
    wicketType: (row.wicket_type ? String(row.wicket_type) : null) as BallEvent['wicketType'],
    dismissedPlayerId: row.dismissed_player_id ? String(row.dismissed_player_id) : null,
    dismissedPlayerName: row.dismissed_player_name ? String(row.dismissed_player_name) : null,
    shotType: row.shot_type ? String(row.shot_type) : null,
    ballSpeedKph: row.ball_speed_kph !== null && row.ball_speed_kph !== undefined ? Number(row.ball_speed_kph) : null,
    scoreRuns: Number(row.score_runs),
    scoreWickets: Number(row.score_wickets),
    scoreLegalBalls: Number(row.score_legal_balls),
    oversStr: String(row.overs_str),
    commentary: String(row.commentary),
    commentarySource: (row.commentary_source ? String(row.commentary_source) : 'live') as BallEvent['commentarySource'],
    createdAt: String(row.created_at),
  };
}

function mapPrediction(row: Record<string, unknown>): PredictionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userName: String(row.user_name),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    bucket: row.bucket as PredictionBucket,
    status: row.status as PredictionRecord['status'],
    actualRuns: row.actual_runs !== null && row.actual_runs !== undefined ? Number(row.actual_runs) : null,
    actualBucket: row.actual_bucket ? (String(row.actual_bucket) as PredictionBucket) : null,
    pointsAwarded: Number(row.points_awarded),
    createdAt: String(row.created_at),
  };
}

export class SqliteStore implements Store {
  readonly driver = 'sqlite' as const;
  private db!: DatabaseSyncType;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('fan', 'admin')) DEFAULT 'fan',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        max_overs INTEGER NOT NULL,
        team_a_json TEXT NOT NULL,
        team_b_json TEXT NOT NULL,
        status TEXT NOT NULL,
        current_cycle INTEGER NOT NULL DEFAULT 1,
        current_innings INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        auto_simulate INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balls (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        delivery_index_in_over INTEGER NOT NULL,
        is_legal INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        bowling_team TEXT NOT NULL,
        striker_id TEXT NOT NULL,
        striker_name TEXT NOT NULL,
        non_striker_id TEXT NOT NULL,
        non_striker_name TEXT NOT NULL,
        bowler_id TEXT NOT NULL,
        bowler_name TEXT NOT NULL,
        runs_off_bat INTEGER NOT NULL DEFAULT 0,
        extra_type TEXT NULL,
        extra_runs INTEGER NOT NULL DEFAULT 0,
        total_runs INTEGER NOT NULL,
        is_wicket INTEGER NOT NULL DEFAULT 0,
        wicket_type TEXT NULL,
        dismissed_player_id TEXT NULL,
        dismissed_player_name TEXT NULL,
        shot_type TEXT NULL,
        ball_speed_kph REAL NULL,
        score_runs INTEGER NOT NULL,
        score_wickets INTEGER NOT NULL,
        score_legal_balls INTEGER NOT NULL,
        overs_str TEXT NOT NULL,
        commentary TEXT NOT NULL,
        commentary_source TEXT NOT NULL DEFAULT 'live',
        created_at TEXT NOT NULL,
        UNIQUE(match_id, seq)
      );

      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_over_lookup ON balls(match_id, cycle, innings, over_num);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_name TEXT NOT NULL,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
        status TEXT NOT NULL DEFAULT 'pending',
        actual_runs INTEGER NULL,
        actual_bucket TEXT NULL,
        points_awarded INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(user_id, match_id, cycle, innings, over_num)
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_match_over ON predictions(match_id, cycle, innings, over_num);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        batting_team TEXT NOT NULL,
        total_runs INTEGER NOT NULL,
        total_wickets INTEGER NOT NULL,
        overs_str TEXT NOT NULL,
        summary_text TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'grounded-local',
        created_at TEXT NOT NULL,
        UNIQUE(match_id, cycle, innings)
      );
    `);
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
    }
  }

  async createUser(input: {
    id: string;
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserPublic> {
    const createdAt = new Date().toISOString();
    try {
      this.db
        .prepare(
          `INSERT INTO users (id, email, name, password_hash, role, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(input.id, input.email, input.name, input.passwordHash, input.role, createdAt);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('unique')) {
        throw new ConflictError('An account with this email already exists');
      }
      throw err;
    }
    return {
      id: input.id,
      email: input.email,
      name: input.name,
      role: input.role,
      createdAt,
    };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      ...mapUserPublic(row),
      passwordHash: String(row.password_hash),
    };
  }

  async findUserById(id: string): Promise<UserPublic | null> {
    const row = this.db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapUserPublic(row) : null;
  }

  async upsertMatchSeed(match: MatchRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO matches (
          id, title, venue, format, max_overs, team_a_json, team_b_json,
          status, current_cycle, current_innings, last_seq, auto_simulate, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        match.id,
        match.title,
        match.venue,
        match.format,
        match.maxOvers,
        JSON.stringify(match.teamA),
        JSON.stringify(match.teamB),
        match.status,
        match.currentCycle,
        match.currentInnings,
        match.lastSeq,
        match.autoSimulate ? 1 : 0,
        match.updatedAt
      );
  }

  async listMatches(): Promise<MatchRecord[]> {
    const rows = this.db.prepare(`SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, id ASC`).all() as Record<
      string,
      unknown
    >[];
    return rows.map(mapMatch);
  }

  async getMatchById(matchId: string): Promise<MatchRecord | null> {
    const row = this.db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as
      | Record<string, unknown>
      | undefined;
    return row ? mapMatch(row) : null;
  }

  async updateMatchState(
    matchId: string,
    patch: Partial<Pick<MatchRecord, 'status' | 'currentCycle' | 'currentInnings' | 'lastSeq' | 'autoSimulate' | 'updatedAt'>>
  ): Promise<MatchRecord> {
    const existing = await this.getMatchById(matchId);
    if (!existing) throw new Error(`Match ${matchId} not found`);
    const next: MatchRecord = {
      ...existing,
      ...patch,
      updatedAt: patch.updatedAt || new Date().toISOString(),
    };
    this.db
      .prepare(
        `UPDATE matches
         SET status = ?, current_cycle = ?, current_innings = ?, last_seq = ?, auto_simulate = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.status,
        next.currentCycle,
        next.currentInnings,
        next.lastSeq,
        next.autoSimulate ? 1 : 0,
        next.updatedAt,
        matchId
      );
    return next;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<BallEvent[]> {
    const rows = this.db
      .prepare(`SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`)
      .all(matchId, sinceSeq) as Record<string, unknown>[];
    return rows.map(mapBall);
  }

  async getCycleBalls(matchId: string, cycle: number): Promise<BallEvent[]> {
    const rows = this.db
      .prepare(`SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC`)
      .all(matchId, cycle) as Record<string, unknown>[];
    return rows.map(mapBall);
  }

  async insertBallTransactional(
    matchId: string,
    buildBall: (nextSeq: number, match: MatchRecord, cycleBalls: BallEvent[]) => {
      ball: BallEvent;
      nextStatus: MatchRecord['status'];
      nextInnings: 1 | 2;
      nextCycle: number;
    }
  ): Promise<{ ball: BallEvent; match: MatchRecord }> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const matchRow = this.db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as
        | Record<string, unknown>
        | undefined;
      if (!matchRow) {
        throw new Error(`Match ${matchId} not found`);
      }
      const match = mapMatch(matchRow);
      const cycleRows = this.db
        .prepare(`SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC`)
        .all(matchId, match.currentCycle) as Record<string, unknown>[];
      const cycleBalls = cycleRows.map(mapBall);

      const nextSeq = match.lastSeq + 1;
      const { ball, nextStatus, nextInnings, nextCycle } = buildBall(nextSeq, match, cycleBalls);

      this.db
        .prepare(
          `INSERT INTO balls (
            id, match_id, seq, cycle, innings, over_num, ball_in_over, delivery_index_in_over,
            is_legal, batting_team, bowling_team, striker_id, striker_name, non_striker_id, non_striker_name,
            bowler_id, bowler_name, runs_off_bat, extra_type, extra_runs, total_runs,
            is_wicket, wicket_type, dismissed_player_id, dismissed_player_name, shot_type, ball_speed_kph,
            score_runs, score_wickets, score_legal_balls, overs_str, commentary, commentary_source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          ball.id,
          ball.matchId,
          ball.seq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ballInOver,
          ball.deliveryIndexInOver,
          ball.isLegal ? 1 : 0,
          ball.battingTeam,
          ball.bowlingTeam,
          ball.strikerId,
          ball.strikerName,
          ball.nonStrikerId,
          ball.nonStrikerName,
          ball.bowlerId,
          ball.bowlerName,
          ball.runsOffBat,
          ball.extraType,
          ball.extraRuns,
          ball.totalRuns,
          ball.isWicket ? 1 : 0,
          ball.wicketType,
          ball.dismissedPlayerId,
          ball.dismissedPlayerName,
          ball.shotType,
          ball.ballSpeedKph,
          ball.scoreRuns,
          ball.scoreWickets,
          ball.scoreLegalBalls,
          ball.oversStr,
          ball.commentary,
          ball.commentarySource,
          ball.createdAt
        );

      const updatedAt = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE matches
           SET status = ?, current_innings = ?, current_cycle = ?, last_seq = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(nextStatus, nextInnings, nextCycle, nextSeq, updatedAt, matchId);

      this.db.exec('COMMIT');

      return {
        ball,
        match: {
          ...match,
          status: nextStatus,
          currentInnings: nextInnings,
          currentCycle: nextCycle,
          lastSeq: nextSeq,
          updatedAt,
        },
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: BallEvent['commentarySource']
  ): Promise<void> {
    this.db
      .prepare(`UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?`)
      .run(commentary, source, matchId, seq);
  }

  async upsertInningsSummary(summary: InningsSummaryRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO innings_summaries (
          id, match_id, cycle, innings, batting_team, total_runs, total_wickets,
          overs_str, summary_text, highlights_json, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(match_id, cycle, innings) DO UPDATE SET
          summary_text = excluded.summary_text,
          highlights_json = excluded.highlights_json,
          source = excluded.source`
      )
      .run(
        summary.id,
        summary.matchId,
        summary.cycle,
        summary.innings,
        summary.battingTeam,
        summary.totalRuns,
        summary.totalWickets,
        summary.oversStr,
        summary.summaryText,
        JSON.stringify(summary.highlights),
        summary.source,
        summary.createdAt
      );
  }

  async getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryRecord[]> {
    const rows = this.db
      .prepare(`SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC`)
      .all(matchId, cycle) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id),
      matchId: String(row.match_id),
      cycle: Number(row.cycle),
      innings: Number(row.innings) as 1 | 2,
      battingTeam: String(row.batting_team),
      totalRuns: Number(row.total_runs),
      totalWickets: Number(row.total_wickets),
      oversStr: String(row.overs_str),
      summaryText: String(row.summary_text),
      highlights: JSON.parse(String(row.highlights_json)) as string[],
      source: String(row.source) as 'ai' | 'grounded-local',
      createdAt: String(row.created_at),
    }));
  }

  async hasOverStarted(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<boolean> {
    const row = this.db
      .prepare(
        `SELECT 1 FROM balls
         WHERE match_id = ? AND cycle = ? AND (innings > ? OR (innings = ? AND over_num >= ?))
         LIMIT 1`
      )
      .get(matchId, cycle, innings, innings, over);
    return Boolean(row);
  }

  async createPrediction(input: {
    id: string;
    userId: string;
    userName: string;
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRecord> {
    const createdAt = new Date().toISOString();
    // Serialize the lock check with ball insertion using the same write lock.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const match = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(input.matchId) as Record<string, unknown> | undefined;
      const started = this.db.prepare(
        'SELECT 1 FROM balls WHERE match_id = ? AND cycle = ? AND (innings > ? OR (innings = ? AND over_num >= ?)) LIMIT 1'
      ).get(input.matchId, input.cycle, input.innings, input.innings, input.over);
      if (!match || Number(match.current_cycle) !== input.cycle || match.status === 'completed' || Number(match.current_innings) > input.innings || started) {
        throw new ConflictError('This over has started or the match cycle has changed');
      }
      const cycleRows = this.db.prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC').all(input.matchId, input.cycle) as Record<string, unknown>[];
      const next = deriveMatchScorecard(mapMatch(match), cycleRows.map(mapBall)).scorecard.nextPredictable;
      if (!next || next.innings !== input.innings || next.over !== input.over) {
        throw new ConflictError('Predictions are only open for the next over');
      }
      this.db
        .prepare(
          `INSERT INTO predictions (
            id, user_id, user_name, match_id, cycle, innings, over_num, bucket, status, points_awarded, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`
        )
        .run(input.id, input.userId, input.userName, input.matchId, input.cycle, input.innings, input.over, input.bucket, createdAt);
      this.db.exec('COMMIT');
    } catch (err: unknown) {
      this.db.exec('ROLLBACK');
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('unique')) {
        throw new ConflictError('You have already submitted a prediction for this over');
      }
      throw err;
    }
    return {
      id: input.id,
      userId: input.userId,
      userName: input.userName,
      matchId: input.matchId,
      cycle: input.cycle,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      status: 'pending',
      actualRuns: null,
      actualBucket: null,
      pointsAwarded: 0,
      createdAt,
    };
  }

  async getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRecord[]> {
    const rows = cycle !== undefined
      ? (this.db
          .prepare(
            `SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND cycle = ? ORDER BY innings DESC, over_num DESC`
          )
          .all(matchId, userId, cycle) as Record<string, unknown>[])
      : (this.db
          .prepare(`SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 30`)
          .all(matchId, userId) as Record<string, unknown>[]);
    return rows.map(mapPrediction);
  }

  async getCrowdDistribution(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number
  ): Promise<CrowdDistribution> {
    const rows = this.db
      .prepare(
        `SELECT bucket, COUNT(*) as cnt
         FROM predictions
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?
         GROUP BY bucket`
      )
      .all(matchId, cycle, innings, over) as Array<{ bucket: PredictionBucket; cnt: number }>;

    const buckets: Record<PredictionBucket, number> = { '0-5': 0, '6-10': 0, '11+': 0 };
    let total = 0;
    for (const r of rows) {
      buckets[r.bucket] = Number(r.cnt);
      total += Number(r.cnt);
    }
    return { innings, over, total, buckets };
  }

  async scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
    actualBucket: PredictionBucket,
    scorer: (predicted: PredictionBucket) => number
  ): Promise<PredictionRecord[]> {
    const pendingRows = this.db
      .prepare(
        `SELECT * FROM predictions
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`
      )
      .all(matchId, cycle, innings, over) as Record<string, unknown>[];

    if (pendingRows.length === 0) return [];

    const updated: PredictionRecord[] = [];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const stmt = this.db.prepare(
        `UPDATE predictions
         SET status = 'scored', actual_runs = ?, actual_bucket = ?, points_awarded = ?
         WHERE id = ? AND status = 'pending'`
      );
      for (const row of pendingRows) {
        const pred = mapPrediction(row);
        const pts = scorer(pred.bucket);
        stmt.run(actualRuns, actualBucket, pts, pred.id);
        updated.push({
          ...pred,
          status: 'scored',
          actualRuns,
          actualBucket,
          pointsAwarded: pts,
        });
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return updated;
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT
           user_id,
           user_name,
           SUM(points_awarded) as points,
           SUM(CASE WHEN status = 'scored' AND points_awarded = 10 THEN 1 ELSE 0 END) as exact_hits,
           SUM(CASE WHEN status = 'scored' AND points_awarded = 3 THEN 1 ELSE 0 END) as adjacent_hits,
           COUNT(*) as total_predictions,
           SUM(CASE WHEN status = 'scored' THEN 1 ELSE 0 END) as scored_predictions
         FROM predictions
         WHERE match_id = ?
         GROUP BY user_id, user_name
         ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, total_predictions ASC, user_name ASC`
      )
      .all(matchId) as Record<string, unknown>[];

    // Compute active exact/scoring streak per user
    const recentScored = this.db
      .prepare(
        `SELECT user_id, points_awarded
         FROM predictions
         WHERE match_id = ? AND status = 'scored'
         ORDER BY cycle DESC, innings DESC, over_num DESC`
      )
      .all(matchId) as Array<{ user_id: string; points_awarded: number }>;

    const streakMap = new Map<string, number>();
    const brokenMap = new Set<string>();
    for (const r of recentScored) {
      if (brokenMap.has(r.user_id)) continue;
      if (Number(r.points_awarded) > 0) {
        streakMap.set(r.user_id, (streakMap.get(r.user_id) ?? 0) + 1);
      } else {
        brokenMap.add(r.user_id);
      }
    }

    return rows.map((row, index) => {
      const scored = Number(row.scored_predictions);
      const exact = Number(row.exact_hits);
      return {
        rank: index + 1,
        userId: String(row.user_id),
        name: String(row.user_name),
        points: Number(row.points),
        exactHits: exact,
        adjacentHits: Number(row.adjacent_hits),
        totalPredictions: Number(row.total_predictions),
        scoredPredictions: scored,
        accuracy: scored > 0 ? Math.round(((exact + Number(row.adjacent_hits)) / scored) * 100) : 0,
        streak: streakMap.get(String(row.user_id)) ?? 0,
      };
    });
  }

  async insertChatMessage(msg: ChatMessageRecord): Promise<ChatMessageRecord> {
    this.db
      .prepare(
        `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(msg.id, msg.matchId, msg.userId, msg.userName, msg.userRole, msg.text, msg.createdAt);
    return msg;
  }

  async getRecentChatMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const rows = this.db
      .prepare(`SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(matchId, limit) as Record<string, unknown>[];
    return rows
      .reverse()
      .map((row) => ({
        id: String(row.id),
        matchId: String(row.match_id),
        userId: String(row.user_id),
        userName: String(row.user_name),
        userRole: row.user_role as UserRole,
        text: String(row.text),
        createdAt: String(row.created_at),
      }));
  }
}
