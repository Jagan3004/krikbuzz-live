import {
  BallEvent,
  ChatMessageRecord,
  CrowdDistribution,
  LeaderboardEntry,
  MatchOverview,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
} from '../types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_PREFIX = 'krikbuzz_match_cache_';

export function loadStoredAuth(): { token: string | null; user: UserPublic | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    return { token, user: rawUser ? (JSON.parse(rawUser) as UserPublic) : null };
  } catch {
    return { token: null, user: null };
  }
}

export function saveStoredAuth(token: string | null, user: UserPublic | null): void {
  if (token && user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }
}

export function saveOfflineMatchCache(
  matchId: string,
  payload: { scorecard: MatchScorecard; balls: BallEvent[]; updatedAt: string }
): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

export function loadOfflineMatchCache(
  matchId: string
): { scorecard: MatchScorecard; balls: BallEvent[]; updatedAt: string } | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    return raw ? (JSON.parse(raw) as { scorecard: MatchScorecard; balls: BallEvent[]; updatedAt: string }) : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, String(data.error || `Request failed (${res.status})`), data);
  }
  return data as T;
}

export const api = {
  health() {
    return requestJson<{ status: string; instanceId: string; storage: string; busMode: string }>('/api/health');
  },
  signup(body: { email: string; password: string; name: string }) {
    return requestJson<{ token: string; user: UserPublic }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  login(body: { email: string; password: string }) {
    return requestJson<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  me(token: string) {
    return requestJson<{ user: UserPublic }>('/api/auth/me', {}, token);
  },
  listMatches() {
    return requestJson<{ matches: MatchOverview[] }>('/api/matches');
  },
  getMatch(matchId: string) {
    return requestJson<{
      match: MatchOverview;
      scorecard: MatchScorecard;
      crowd: CrowdDistribution | null;
      leaderboard: LeaderboardEntry[];
      recentChat: ChatMessageRecord[];
    }>(`/api/matches/${encodeURIComponent(matchId)}`);
  },
  getBallsSince(matchId: string, sinceSeq: number) {
    return requestJson<{ balls: BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${sinceSeq}`
    );
  },
  getPredictions(matchId: string, token?: string | null) {
    return requestJson<{
      predictions: PredictionRecord[];
      crowd: CrowdDistribution | null;
      nextPredictable: { innings: 1 | 2; over: number } | null;
    }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {}, token);
  },
  submitPrediction(
    matchId: string,
    body: { innings: 1 | 2; over: number; bucket: PredictionBucket },
    token: string
  ) {
    return requestJson<{ prediction: PredictionRecord; crowd: CrowdDistribution }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      token
    );
  },
  getLeaderboard(matchId: string) {
    return requestJson<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    );
  },
  sendChat(matchId: string, text: string, token: string) {
    return requestJson<{ message: ChatMessageRecord; rateLimitRemaining: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      token
    );
  },
  askMatch(matchId: string, question: string) {
    return requestJson<{ answer: string; grounded: boolean; refused: boolean; source: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      }
    );
  },
  simulate(
    matchId: string,
    body: Record<string, unknown>,
    token: string
  ) {
    return requestJson<{ ball?: BallEvent; balls?: BallEvent[]; scorecard?: MatchScorecard; autoSimulate?: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      token
    );
  },
  getExternalMatches(refresh = false) {
    return requestJson<{
      enabled: boolean;
      cachedAt: string | null;
      quota: { hitsToday?: number; hitsLimit?: number } | null;
      matches: Array<{
        id: string;
        provider?: 'DataSportsAPI' | 'CricAPI';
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
        scoreText: [string, string];
      }>;
      error?: string;
    }>(`/api/external/matches${refresh ? '?refresh=true' : ''}`);
  },
  getExternalScorecard(externalId: string) {
    return requestJson<{
      scorecard: {
        id: string;
        name: string;
        status: string;
        venue: string;
        score: Array<{ inning: string; r: number; w: number; o: number }>;
        scorecard?: Array<{
          inning: string;
          batting: Array<{ batsman: { name: string }; r: number; b: number; '4s': number; '6s': number; 'dismissal-text'?: string }>;
          bowling: Array<{ bowler: { name: string }; o: number; r: number; w: number; eco: number }>;
        }>;
      };
    }>(`/api/external/matches/${encodeURIComponent(externalId)}/scorecard`);
  },
  importExternalMatch(externalId: string, token: string) {
    return requestJson<{ match: MatchOverview }>(
      `/api/external/matches/${encodeURIComponent(externalId)}/import`,
      { method: 'POST', body: '{}' },
      token
    );
  },
};
