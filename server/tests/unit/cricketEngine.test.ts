import { describe, expect, it } from 'vitest';
import {
  calculateRunRate,
  deriveMatchScorecard,
  formatOvers,
  getBucketForRuns,
  scorePredictionBucket,
} from '../../src/cricket/engine.js';
import { createSeedMatches } from '../../src/cricket/squads.js';
import { BallEvent } from '../../src/types.js';

function makeBall(seq: number, overrides: Partial<BallEvent> = {}): BallEvent {
  return {
    id: `b-${seq}`,
    matchId: 'demo',
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: seq,
    deliveryIndexInOver: seq,
    isLegal: true,
    battingTeam: 'Mumbai Mavericks',
    bowlingTeam: 'Bengaluru Strikers',
    strikerId: 'mum-1',
    strikerName: 'R. Sharma',
    nonStrikerId: 'mum-2',
    nonStrikerName: 'Y. Jaiswal',
    bowlerId: 'blr-8',
    bowlerName: 'B. Kumar',
    runsOffBat: 1,
    extraType: null,
    extraRuns: 0,
    totalRuns: 1,
    isWicket: false,
    wicketType: null,
    dismissedPlayerId: null,
    dismissedPlayerName: null,
    shotType: 'drive',
    ballSpeedKph: 138,
    scoreRuns: seq,
    scoreWickets: 0,
    scoreLegalBalls: seq,
    oversStr: formatOvers(seq),
    commentary: 'test ball',
    commentarySource: 'live',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Cricket Engine & Prediction Scoring', () => {
  it('formats overs correctly on legal balls only (wides/no-balls do not advance legal balls)', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(1)).toBe('0.1');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(14)).toBe('2.2');
    expect(calculateRunRate(45, 30)).toBe(9);
    expect(calculateRunRate(5, 0)).toBe(0);

    const match = createSeedMatches()[0];
    const balls = [
      makeBall(1, { runsOffBat: 4, totalRuns: 4, isLegal: true }),
      makeBall(2, { runsOffBat: 0, extraType: 'WD', extraRuns: 1, totalRuns: 1, isLegal: false }),
      makeBall(3, { runsOffBat: 6, extraType: 'NB', extraRuns: 1, totalRuns: 7, isLegal: false }),
      makeBall(4, { runsOffBat: 0, isWicket: true, wicketType: 'bowled', dismissedPlayerId: 'mum-1', dismissedPlayerName: 'R. Sharma', totalRuns: 0, isLegal: true }),
    ];

    const { scorecard } = deriveMatchScorecard(match, balls);
    expect(scorecard.innings1.runs).toBe(12);
    expect(scorecard.innings1.wickets).toBe(1);
    expect(scorecard.innings1.legalBalls).toBe(2);
    expect(scorecard.innings1.overs).toBe('0.2');
    expect(scorecard.innings1.runRate).toBe(36);
    expect(scorecard.innings1.extras.wides).toBe(1);
    expect(scorecard.innings1.extras.noBalls).toBe(1);
  });

  it('scores over prediction buckets (+10 exact, +3 adjacent, 0 distant)', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(10)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');

    expect(scorePredictionBucket('0-5', 4)).toEqual({ actualBucket: '0-5', points: 10 });
    expect(scorePredictionBucket('0-5', 8)).toEqual({ actualBucket: '6-10', points: 3 });
    expect(scorePredictionBucket('0-5', 14)).toEqual({ actualBucket: '11+', points: 0 });
    expect(scorePredictionBucket('6-10', 2)).toEqual({ actualBucket: '0-5', points: 3 });
    expect(scorePredictionBucket('6-10', 18)).toEqual({ actualBucket: '11+', points: 3 });
    expect(scorePredictionBucket('11+', 15)).toEqual({ actualBucket: '11+', points: 10 });
  });
});
