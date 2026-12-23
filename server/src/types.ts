export type UserRole = 'fan' | 'admin';

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface UserRecord extends UserPublic {
  passwordHash: string;
}

export interface PlayerInfo {
  id: string;
  name: string;
  shortName: string;
  role: 'BAT' | 'BOWL' | 'AR' | 'WK';
  battingStyle: 'RHB' | 'LHB';
  bowlingStyle?: string;
}

export interface TeamInfo {
  name: string;
  shortName: string;
  color: string;
  accent: string;
  squad: PlayerInfo[];
}

export type MatchStatus = 'live' | 'innings_break' | 'completed';

export interface MatchRecord {
  id: string;
  title: string;
  venue: string;
  format: string;
  maxOvers: number;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: MatchStatus;
  currentCycle: number;
  currentInnings: 1 | 2;
  lastSeq: number;
  autoSimulate: boolean;
  updatedAt: string;
}

export type ExtraType = 'WD' | 'NB' | 'B' | 'LB' | null;
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped' | null;
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface BallEvent {
  id: string;
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  deliveryIndexInOver: number;
  isLegal: boolean;
  battingTeam: string;
  bowlingTeam: string;
  strikerId: string;
  strikerName: string;
  nonStrikerId: string;
  nonStrikerName: string;
  bowlerId: string;
  bowlerName: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  totalRuns: number;
  isWicket: boolean;
  wicketType: WicketType;
  dismissedPlayerId: string | null;
  dismissedPlayerName: string | null;
  shotType: string | null;
  ballSpeedKph: number | null;
  scoreRuns: number;
  scoreWickets: number;
  scoreLegalBalls: number;
  oversStr: string;
  commentary: string;
  commentarySource: 'live' | 'ai' | 'grounded-local';
  createdAt: string;
}

export interface BatterStat {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalText: string;
  onStrike: boolean;
}

export interface BowlerStat {
  playerId: string;
  name: string;
  overs: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  dots: number;
  economy: number;
  isCurrentBowler: boolean;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  balls: string[];
  bucket: PredictionBucket;
  completed: boolean;
}

export interface OverStripPill {
  label: string;
  kind: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  battingShort: string;
  bowlingTeam: string;
  bowlingShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  fours: number;
  sixes: number;
  dots: number;
  striker: BatterStat | null;
  nonStriker: BatterStat | null;
  currentBowler: BowlerStat | null;
  nextOverBowler: PlayerInfo | null;
  currentPartnership: { runs: number; balls: number };
  batting: BatterStat[];
  bowling: BowlerStat[];
  fallOfWickets: Array<{
    wicketNumber: number;
    score: number;
    over: string;
    batterName: string;
    wicketType: string;
    bowlerName: string;
  }>;
  overSummaries: OverSummary[];
  recentBalls: BallEvent[];
  thisOverPills: OverStripPill[];
  completed: boolean;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  battingTeam: string;
  totalRuns: number;
  totalWickets: number;
  oversStr: string;
  summaryText: string;
  highlights: string[];
  source: 'ai' | 'grounded-local';
  createdAt: string;
}

export interface MatchScorecard {
  matchId: string;
  title: string;
  venue: string;
  format: string;
  maxOvers: number;
  status: MatchStatus;
  cycle: number;
  currentInnings: 1 | 2;
  currentOver: number;
  nextPredictable: { innings: 1 | 2; over: number } | null;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  winProbability: { teamA: number; teamB: number };
  resultText: string | null;
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
  lastSeq: number;
  inningsSummaries: InningsSummaryRecord[];
}

export interface PredictionRecord {
  id: string;
  userId: string;
  userName: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  totalPredictions: number;
  scoredPredictions: number;
  accuracy: number;
  streak: number;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export interface CrowdDistribution {
  innings: 1 | 2;
  over: number;
  total: number;
  buckets: Record<PredictionBucket, number>;
}
