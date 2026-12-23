import {
  BallEvent,
  ChatMessageRecord,
  CrowdDistribution,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
  UserRecord,
  UserRole,
} from '../types.js';

export class ConflictError extends Error {
  statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class ValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export interface Store {
  readonly driver: 'sqlite' | 'postgres';
  init(): Promise<void>;
  close(): Promise<void>;

  // Users & Auth
  createUser(input: {
    id: string;
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserPublic>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserPublic | null>;

  // Matches & Balls
  upsertMatchSeed(match: MatchRecord): Promise<void>;
  listMatches(): Promise<MatchRecord[]>;
  getMatchById(matchId: string): Promise<MatchRecord | null>;
  updateMatchState(
    matchId: string,
    patch: Partial<Pick<MatchRecord, 'status' | 'currentCycle' | 'currentInnings' | 'lastSeq' | 'autoSimulate' | 'updatedAt'>>
  ): Promise<MatchRecord>;
  getBallsSince(matchId: string, sinceSeq: number): Promise<BallEvent[]>;
  getCycleBalls(matchId: string, cycle: number): Promise<BallEvent[]>;
  insertBallTransactional(
    matchId: string,
    buildBall: (nextSeq: number, match: MatchRecord, cycleBalls: BallEvent[]) => {
      ball: BallEvent;
      nextStatus: MatchRecord['status'];
      nextInnings: 1 | 2;
      nextCycle: number;
    }
  ): Promise<{ ball: BallEvent; match: MatchRecord }>;
  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    source: BallEvent['commentarySource']
  ): Promise<void>;

  // Innings Summaries (G2)
  upsertInningsSummary(summary: InningsSummaryRecord): Promise<void>;
  getInningsSummaries(matchId: string, cycle: number): Promise<InningsSummaryRecord[]>;

  // Predictions & Leaderboard (M4)
  hasOverStarted(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<boolean>;
  createPrediction(input: {
    id: string;
    userId: string;
    userName: string;
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRecord>;
  getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRecord[]>;
  getCrowdDistribution(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<CrowdDistribution>;
  scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
    actualBucket: PredictionBucket,
    scorer: (predicted: PredictionBucket) => number
  ): Promise<PredictionRecord[]>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;

  // Chat (M5)
  insertChatMessage(msg: ChatMessageRecord): Promise<ChatMessageRecord>;
  getRecentChatMessages(matchId: string, limit?: number): Promise<ChatMessageRecord[]>;
}
