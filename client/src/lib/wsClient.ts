import {
  BallEvent,
  ChatMessageRecord,
  CrowdDistribution,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchScorecard,
} from '../types';

export type WsMessage =
  | ({
      type: 'ball';
      seq: number;
      ball?: BallEvent;
      scorecard?: MatchScorecard;
    } & BallEvent)
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string;
      commentarySource: BallEvent['commentarySource'];
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessageRecord;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'crowd';
      matchId: string;
      crowd: CrowdDistribution;
    }
  | {
      type: 'innings_summary';
      matchId: string;
      summary: InningsSummaryRecord;
    }
  | {
      type: 'snapshot';
      matchId: string;
      replayedCount: number;
      lastSeq: number;
      scorecard: MatchScorecard;
      leaderboard: LeaderboardEntry[];
      crowd: CrowdDistribution | null;
      recentChat: ChatMessageRecord[];
    };

export function buildWsUrl(matchId: string, sinceSeq?: number): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const base = `${proto}//${window.location.host}/ws`;
  const params = new URLSearchParams({ matchId });
  if (sinceSeq !== undefined) {
    params.set('since', String(sinceSeq));
  }
  return `${base}?${params.toString()}`;
}
