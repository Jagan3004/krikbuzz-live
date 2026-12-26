import { Pool } from 'pg';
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
    autoSimulate: Boolean(row.auto_simulate),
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
    isLegal: Boolean(row.is_legal),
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
    isWicket: Boolean(row.is_wicket),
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

export class PostgresStore implements Store {
  readonly driver = 'postgres' as const;
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  async init(): Promise<void> {
    await this.pool.query(`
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
        auto_simulate BOOLEAN NOT NULL DEFAULT TRUE,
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
        is_legal BOOLEAN NOT NULL,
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
        is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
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
    await this.pool.end();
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
      await this.pool.query(
        `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [input.id, input.email, input.name, input.passwordHash, input.role, createdAt]
      );
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (code === '23505') {
        throw new ConflictError('An account with this email already exists');
      }
      throw err;
    }
    return { id: input.id, email: input.email, name: input.name, role: input.role, createdAt };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0] as Record<string, unknown>;
    return { ...mapUserPublic(row), passwordHash: String(row.password_hash) };
  }

  async findUserById(id: string): Promise<UserPublic | null> {
    const res = await this.pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
    return res.rows.length ? mapUserPublic(res.rows[0] as Record<string, unknown>) : null;
  }

  async upsertMatchSeed(match: MatchRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO matches (
        id, title, venue, format, max_overs, team_a_json, team_b_json,
        status, current_cycle, current_innings, last_seq, auto_simulate, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      ON CONFLICT (id) DO NOTHING`,
      [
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
        match.autoSimulate,
        match.updatedAt,
      ]
    );
  }

  async listMatches(): Promise<MatchRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, id ASC`
    );
    return res.rows.map((r) => mapMatch(r as Record<string, unknown>));
  }

  async getMatchById(matchId: string): Promise<MatchRecord | null> {
    const res = await this.pool.query(`SELECT * FROM matches WHERE id = $1`, [matchId]);
    return res.rows.length ? mapMatch(res.rows[0] as Record<string, unknown>) : null;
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
    await this.pool.query(
      `UPDATE matches
       SET status = $1, current_cycle = $2, current_innings = $3, last_seq = $4, auto_simulate = $5, updated_at = $6
       WHERE id = $7`,
      [next.status, next.currentCycle, next.currentInnings, next.lastSeq, next.autoSimulate, next.updatedAt, matchId]
    );
    return next;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<BallEvent[]> {
    const res = await this.pool.query(
      `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`,
      [matchId, sinceSeq]
    );
    return res.rows.map((r) => mapBall(r as Record<string, unknown>));
  }

  async getCycleBalls(matchId: string, cycle: number): Promise<BallEvent[]> {
    const res = await this.pool.query(
      `SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC`,
      [matchId, cycle]
    );
    return res.rows.map((r) => mapBall(r as Record<string, unknown>));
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const matchRes = await client.query(`SELECT * FROM matches WHERE id = $1 FOR UPDATE`, [matchId]);
      if (matchRes.rows.length === 0) throw new Error(`Match ${matchId} not found`);
      const match = mapMatch(matchRes.rows[0] as Record<string, unknown>);
      const cycleRes = await client.query(
        `SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC`,
        [matchId, match.currentCycle]
      );
      const cycleBalls = cycleRes.rows.map((r) => mapBall(r as Record<string, unknown>));
      const nextSeq = match.lastSeq + 1;
      const { ball, nextStatus, nextInnings, nextCycle } = buildBall(nextSeq, match, cycleBalls);

      await client.query(
        `INSERT INTO balls (
          id, match_id, seq, cycle, innings, over_num, ball_in_over, delivery_index_in_over,
          is_legal, batting_team, bowling_team, striker_id, striker_name, non_striker_id, non_striker_name,
          bowler_id, bowler_name, runs_off_bat, extra_type, extra_runs, total_runs,
          is_wicket, wicket_type, dismissed_player_id, dismissed_player_name, shot_type, ball_speed_kph,
          score_runs, score_wickets, score_legal_balls, overs_str, commentary, commentary_source, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34)`,
        [
          ball.id,
          ball.matchId,
          ball.seq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ballInOver,
          ball.deliveryIndexInOver,
          ball.isLegal,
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
          ball.isWicket,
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
          ball.createdAt,
        ]
      );

      const updatedAt = new Date().toISOString();
      await client.query(
        `UPDATE matches SET status = $1, current_innings = $2, current_cycle = $3, last_seq = $4, updated_at = $5 WHERE id = $6`,
        [nextStatus, nextInnings, nextCycle, nextSeq, updatedAt, matchId]
      );
      await client.query('COMMIT');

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
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: BallEvent['commentarySource']
  ): Promise<void> {
    await this.pool.query(
      `UPDATE balls SET commentary = $1, commentary_source = $2 WHERE match_id = $3 AND seq = $4`,
      [commentary, source, matchId, seq]
    );
  }

  async upsertInningsSummary(summary: InningsSummaryRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO innings_summaries (
        id, match_id, cycle, innings, batting_team, total_runs, total_wickets,
        overs_str, summary_text, highlights_json, source, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (match_id, cycle, innings) DO UPDATE SET
        summary_text = EXCLUDED.summary_text,
        highlights_json = EXCLUDED.highlights_json,
        source = EXCLUDED.source`,
      [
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
        summary.createdAt,
      ]
    );
  }

  async getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC`,
      [matchId, cycle]
    );
    return res.rows.map((row) => ({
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
    const res = await this.pool.query(
      `SELECT 1 FROM balls
       WHERE match_id = $1 AND cycle = $2 AND (innings > $3 OR (innings = $3 AND over_num >= $4))
       LIMIT 1`,
      [matchId, cycle, innings, over]
    );
    return res.rows.length > 0;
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Ball insertion locks this same match row, so neither operation can
      // pass the over boundary between this check and the insert.
      const match = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [input.matchId]);
      const started = await client.query(
        'SELECT 1 FROM balls WHERE match_id = $1 AND cycle = $2 AND (innings > $3 OR (innings = $3 AND over_num >= $4)) LIMIT 1',
        [input.matchId, input.cycle, input.innings, input.over]
      );
      const row = match.rows[0];
      if (!row || Number(row.current_cycle) !== input.cycle || row.status === 'completed' || Number(row.current_innings) > input.innings || started.rows.length > 0) {
        throw new ConflictError('This over has started or the match cycle has changed');
      }
      const cycleRows = await client.query('SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC', [input.matchId, input.cycle]);
      const next = deriveMatchScorecard(mapMatch(row as Record<string, unknown>), cycleRows.rows.map((r) => mapBall(r as Record<string, unknown>))).scorecard.nextPredictable;
      if (!next || next.innings !== input.innings || next.over !== input.over) {
        throw new ConflictError('Predictions are only open for the next over');
      }
      await client.query(
        `INSERT INTO predictions (
          id, user_id, user_name, match_id, cycle, innings, over_num, bucket, status, points_awarded, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',0,$9)`,
        [input.id, input.userId, input.userName, input.matchId, input.cycle, input.innings, input.over, input.bucket, createdAt]
      );
      await client.query('COMMIT');
    } catch (err: unknown) {
      await client.query('ROLLBACK');
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictError('You have already submitted a prediction for this over');
      }
      throw err;
    } finally {
      client.release();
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
    const res =
      cycle !== undefined
        ? await this.pool.query(
            `SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 AND cycle = $3 ORDER BY innings DESC, over_num DESC`,
            [matchId, userId, cycle]
          )
        : await this.pool.query(
            `SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 30`,
            [matchId, userId]
          );
    return res.rows.map((r) => mapPrediction(r as Record<string, unknown>));
  }

  async getCrowdDistribution(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number
  ): Promise<CrowdDistribution> {
    const res = await this.pool.query(
      `SELECT bucket, COUNT(*)::int as cnt
       FROM predictions
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4
       GROUP BY bucket`,
      [matchId, cycle, innings, over]
    );
    const buckets: Record<PredictionBucket, number> = { '0-5': 0, '6-10': 0, '11+': 0 };
    let total = 0;
    for (const r of res.rows) {
      const b = r.bucket as PredictionBucket;
      buckets[b] = Number(r.cnt);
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
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const pending = await client.query(
        `SELECT * FROM predictions
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND status = 'pending' FOR UPDATE`,
        [matchId, cycle, innings, over]
      );
      const updated: PredictionRecord[] = [];
      for (const row of pending.rows) {
        const pred = mapPrediction(row as Record<string, unknown>);
        const pts = scorer(pred.bucket);
        await client.query(
          `UPDATE predictions SET status = 'scored', actual_runs = $1, actual_bucket = $2, points_awarded = $3 WHERE id = $4`,
          [actualRuns, actualBucket, pts, pred.id]
        );
        updated.push({
          ...pred,
          status: 'scored',
          actualRuns,
          actualBucket,
          pointsAwarded: pts,
        });
      }
      await client.query('COMMIT');
      return updated;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const res = await this.pool.query(
      `SELECT
         user_id,
         user_name,
         SUM(points_awarded)::int as points,
         SUM(CASE WHEN status = 'scored' AND points_awarded = 10 THEN 1 ELSE 0 END)::int as exact_hits,
         SUM(CASE WHEN status = 'scored' AND points_awarded = 3 THEN 1 ELSE 0 END)::int as adjacent_hits,
         COUNT(*)::int as total_predictions,
         SUM(CASE WHEN status = 'scored' THEN 1 ELSE 0 END)::int as scored_predictions
       FROM predictions
       WHERE match_id = $1
       GROUP BY user_id, user_name
       ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, total_predictions ASC, user_name ASC`,
      [matchId]
    );

    const streakRes = await this.pool.query(
      `SELECT user_id, points_awarded
       FROM predictions
       WHERE match_id = $1 AND status = 'scored'
       ORDER BY cycle DESC, innings DESC, over_num DESC`,
      [matchId]
    );
    const streakMap = new Map<string, number>();
    const broken = new Set<string>();
    for (const r of streakRes.rows) {
      const uid = String(r.user_id);
      if (broken.has(uid)) continue;
      if (Number(r.points_awarded) > 0) streakMap.set(uid, (streakMap.get(uid) ?? 0) + 1);
      else broken.add(uid);
    }

    return res.rows.map((row, idx) => {
      const scored = Number(row.scored_predictions);
      const exact = Number(row.exact_hits);
      const adj = Number(row.adjacent_hits);
      return {
        rank: idx + 1,
        userId: String(row.user_id),
        name: String(row.user_name),
        points: Number(row.points),
        exactHits: exact,
        adjacentHits: adj,
        totalPredictions: Number(row.total_predictions),
        scoredPredictions: scored,
        accuracy: scored > 0 ? Math.round(((exact + adj) / scored) * 100) : 0,
        streak: streakMap.get(String(row.user_id)) ?? 0,
      };
    });
  }

  async insertChatMessage(msg: ChatMessageRecord): Promise<ChatMessageRecord> {
    await this.pool.query(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [msg.id, msg.matchId, msg.userId, msg.userName, msg.userRole, msg.text, msg.createdAt]
    );
    return msg;
  }

  async getRecentChatMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [matchId, limit]
    );
    return res.rows
      .reverse()
      .map((r) => ({
        id: String(r.id),
        matchId: String(r.match_id),
        userId: String(r.user_id),
        userName: String(r.user_name),
        userRole: r.user_role as UserRole,
        text: String(r.text),
        createdAt: String(r.created_at),
      }));
  }
}
