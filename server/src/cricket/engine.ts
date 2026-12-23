import {
  BallEvent,
  BatterStat,
  BowlerStat,
  InningsScorecard,
  InningsSummaryRecord,
  MatchRecord,
  MatchScorecard,
  OverSummary,
  OverStripPill,
  PlayerInfo,
  PredictionBucket,
  TeamInfo,
} from '../types.js';

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function getBucketIndex(bucket: PredictionBucket): number {
  if (bucket === '0-5') return 0;
  if (bucket === '6-10') return 1;
  return 2;
}

export function scorePredictionBucket(predicted: PredictionBucket, actualRuns: number): {
  actualBucket: PredictionBucket;
  points: number;
} {
  const actualBucket = getBucketForRuns(actualRuns);
  const diff = Math.abs(getBucketIndex(predicted) - getBucketIndex(actualBucket));
  if (diff === 0) return { actualBucket, points: 10 };
  if (diff === 1) return { actualBucket, points: 3 };
  return { actualBucket, points: 0 };
}

export function getBowlingCandidates(team: TeamInfo): PlayerInfo[] {
  const preferred = team.squad.filter((p) => p.role === 'BOWL' || p.role === 'AR');
  return preferred.length >= 5 ? preferred : team.squad.slice(-5);
}

export function pickBowlerForOver(
  team: TeamInfo,
  overNumber: number,
  lastBowlerId: string | null,
  bowlerOversCount: Map<string, number>,
  maxOversPerBowler: number
): PlayerInfo {
  const candidates = getBowlingCandidates(team);
  // Filter eligible bowlers who did not bowl previous over and haven't hit max quota
  const eligible = candidates.filter(
    (b) => b.id !== lastBowlerId && (bowlerOversCount.get(b.id) ?? 0) < maxOversPerBowler
  );
  const pool = eligible.length > 0 ? eligible : candidates.filter((b) => b.id !== lastBowlerId);
  const finalPool = pool.length > 0 ? pool : candidates;
  return finalPool[(overNumber - 1) % finalPool.length];
}

export interface NextDeliveryContext {
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  deliveryIndexInOver: number;
  battingTeam: TeamInfo;
  bowlingTeam: TeamInfo;
  striker: PlayerInfo;
  nonStriker: PlayerInfo;
  bowler: PlayerInfo;
  currentRuns: number;
  currentWickets: number;
  currentLegalBalls: number;
  target: number | null;
}

function getDismissalLabel(ball: BallEvent): string {
  const bowlerShort = ball.bowlerName;
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${bowlerShort}`;
    case 'lbw':
      return `lbw b ${bowlerShort}`;
    case 'caught':
      return `c field b ${bowlerShort}`;
    case 'stumped':
      return `st wk b ${bowlerShort}`;
    case 'run_out':
      return `run out`;
    default:
      return `out b ${bowlerShort}`;
  }
}

function toBallPill(ball: BallEvent): OverStripPill {
  if (ball.isWicket) {
    return { label: ball.extraType ? `${ball.extraType}+W` : 'W', kind: 'wicket' };
  }
  if (ball.extraType === 'WD') {
    return { label: ball.totalRuns > 1 ? `${ball.totalRuns}wd` : 'wd', kind: 'extra' };
  }
  if (ball.extraType === 'NB') {
    return { label: ball.runsOffBat > 0 ? `${ball.totalRuns}nb` : 'nb', kind: 'extra' };
  }
  if (ball.extraType === 'B' || ball.extraType === 'LB') {
    return { label: `${ball.totalRuns}${ball.extraType.toLowerCase()}`, kind: 'extra' };
  }
  if (ball.runsOffBat === 6) return { label: '6', kind: 'six' };
  if (ball.runsOffBat === 4) return { label: '4', kind: 'four' };
  if (ball.runsOffBat === 0) return { label: '0', kind: 'dot' };
  return { label: String(ball.runsOffBat), kind: 'run' };
}

export function deriveInningsScorecard(
  innings: 1 | 2,
  battingTeam: TeamInfo,
  bowlingTeam: TeamInfo,
  inningsBalls: BallEvent[],
  maxOvers: number,
  target: number | null
): {
  scorecard: InningsScorecard;
  nextContext: NextDeliveryContext | null;
} {
  const ordered = [...inningsBalls].sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dots = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const batterMap = new Map<string, BatterStat>();
  const batterOrder: string[] = [];
  const ensureBatter = (id: string, name: string) => {
    if (!batterMap.has(id)) {
      batterMap.set(id, {
        playerId: id,
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissalText: 'not out',
        onStrike: false,
      });
      batterOrder.push(id);
    }
    return batterMap.get(id)!;
  };

  const bowlerMap = new Map<
    string,
    {
      playerId: string;
      name: string;
      legalBalls: number;
      runsConceded: number;
      wickets: number;
      wides: number;
      noBalls: number;
      dots: number;
    }
  >();
  const bowlerOrder: string[] = [];
  const ensureBowler = (id: string, name: string) => {
    if (!bowlerMap.has(id)) {
      bowlerMap.set(id, {
        playerId: id,
        name,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        dots: 0,
      });
      bowlerOrder.push(id);
    }
    return bowlerMap.get(id)!;
  };

  // Active crease tracking
  let striker = battingTeam.squad[0];
  let nonStriker = battingTeam.squad[1];
  let nextBatterIdx = 2;
  ensureBatter(striker.id, striker.name);
  ensureBatter(nonStriker.id, nonStriker.name);

  let partnershipRuns = 0;
  let partnershipBalls = 0;
  const fallOfWickets: InningsScorecard['fallOfWickets'] = [];
  const overBuckets = new Map<number, { runs: number; wickets: number; legalBalls: number; pills: OverStripPill[] }>();

  let lastCompletedOverBowlerId: string | null = null;
  let currentOverBowlerId: string | null = null;
  const bowlerCompletedOvers = new Map<string, number>();

  for (const ball of ordered) {
    // Sync crease identities with persisted ball event in case custom override or restart happened
    const bStriker = battingTeam.squad.find((p) => p.id === ball.strikerId) || striker;
    const bNonStriker = battingTeam.squad.find((p) => p.id === ball.nonStrikerId) || nonStriker;
    striker = bStriker;
    nonStriker = bNonStriker;

    const batStat = ensureBatter(ball.strikerId, ball.strikerName);
    ensureBatter(ball.nonStrikerId, ball.nonStrikerName);
    const bowlStat = ensureBowler(ball.bowlerId, ball.bowlerName);
    currentOverBowlerId = ball.bowlerId;

    runs += ball.totalRuns;
    if (ball.isLegal) legalBalls += 1;

    // Batter accounting (wides do not count as balls faced)
    if (ball.extraType !== 'WD') {
      batStat.balls += 1;
      partnershipBalls += 1;
    }
    batStat.runs += ball.runsOffBat;
    if (ball.runsOffBat === 4) {
      batStat.fours += 1;
      fours += 1;
    } else if (ball.runsOffBat === 6) {
      batStat.sixes += 1;
      sixes += 1;
    }

    // Extras accounting
    if (ball.extraType) {
      extras.total += ball.extraRuns;
      if (ball.extraType === 'WD') extras.wides += ball.extraRuns;
      else if (ball.extraType === 'NB') extras.noBalls += ball.extraRuns;
      else if (ball.extraType === 'B') extras.byes += ball.extraRuns;
      else if (ball.extraType === 'LB') extras.legByes += ball.extraRuns;
    }

    // Bowler accounting (byes & leg-byes not charged to bowler)
    if (ball.isLegal) bowlStat.legalBalls += 1;
    if (ball.extraType === 'WD') {
      bowlStat.wides += 1;
      bowlStat.runsConceded += ball.totalRuns;
    } else if (ball.extraType === 'NB') {
      bowlStat.noBalls += 1;
      bowlStat.runsConceded += ball.totalRuns;
    } else if (ball.extraType === 'B' || ball.extraType === 'LB') {
      // Byes / leg byes don't count against bowler runs
    } else {
      bowlStat.runsConceded += ball.runsOffBat;
      if (ball.runsOffBat === 0 && !ball.isWicket) {
        bowlStat.dots += 1;
        dots += 1;
      }
    }

    partnershipRuns += ball.totalRuns;

    // Over summary bucket
    if (!overBuckets.has(ball.over)) {
      overBuckets.set(ball.over, { runs: 0, wickets: 0, legalBalls: 0, pills: [] });
    }
    const ob = overBuckets.get(ball.over)!;
    ob.runs += ball.totalRuns;
    if (ball.isLegal) ob.legalBalls += 1;
    ob.pills.push(toBallPill(ball));

    // Wicket handling
    if (ball.isWicket) {
      wickets += 1;
      ob.wickets += 1;
      if (ball.wicketType !== 'run_out') {
        bowlStat.wickets += 1;
      }
      const dismissedId = ball.dismissedPlayerId || striker.id;
      const dismissedStat = batterMap.get(dismissedId) || batStat;
      dismissedStat.isOut = true;
      dismissedStat.dismissalText = getDismissalLabel(ball);

      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        over: ball.oversStr,
        batterName: dismissedStat.name,
        wicketType: ball.wicketType || 'out',
        bowlerName: ball.bowlerName,
      });

      partnershipRuns = 0;
      partnershipBalls = 0;

      // Replace dismissed batter if wickets < 10
      if (wickets < 10 && nextBatterIdx < battingTeam.squad.length) {
        const incoming = battingTeam.squad[nextBatterIdx++];
        ensureBatter(incoming.id, incoming.name);
        if (dismissedId === nonStriker.id) {
          nonStriker = incoming;
        } else {
          striker = incoming;
        }
      }
    }

    // Strike rotation on runs scored (excluding penalty 1 run for wide/noball)
    const runsRan =
      ball.extraType === 'WD'
        ? Math.max(0, ball.extraRuns - 1)
        : ball.extraType === 'NB'
        ? ball.runsOffBat
        : ball.totalRuns;
    if (!ball.isWicket && runsRan % 2 === 1) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }

    // End of over swap & bowler quota tracking
    if (ball.isLegal && ob.legalBalls === 6) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
      lastCompletedOverBowlerId = ball.bowlerId;
      bowlerCompletedOvers.set(ball.bowlerId, (bowlerCompletedOvers.get(ball.bowlerId) ?? 0) + 1);
      currentOverBowlerId = null;
    }
  }

  // Finalize strike rates & active flags
  const battingList: BatterStat[] = batterOrder.map((id) => {
    const b = batterMap.get(id)!;
    return {
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
      onStrike: !b.isOut && b.playerId === striker.id,
    };
  });

  const bowlingList: BowlerStat[] = bowlerOrder.map((id) => {
    const bw = bowlerMap.get(id)!;
    return {
      playerId: bw.playerId,
      name: bw.name,
      overs: formatOvers(bw.legalBalls),
      legalBalls: bw.legalBalls,
      runsConceded: bw.runsConceded,
      wickets: bw.wickets,
      wides: bw.wides,
      noBalls: bw.noBalls,
      dots: bw.dots,
      economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0,
      isCurrentBowler: bw.playerId === currentOverBowlerId,
    };
  });

  const targetReached = target !== null && runs >= target;
  const allOut = wickets >= 10;
  const oversCompleted = legalBalls >= maxOvers * 6;
  const completed = targetReached || allOut || oversCompleted;

  const overSummaries: OverSummary[] = Array.from(overBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([over, data]) => ({
      over,
      runs: data.runs,
      wickets: data.wickets,
      legalBalls: data.legalBalls,
      balls: data.pills.map((p) => p.label),
      bucket: getBucketForRuns(data.runs),
      completed: data.legalBalls >= 6 || completed,
    }));

  // Determine current/active over for pills
  const currentOverNumber = Math.min(maxOvers, Math.floor(legalBalls / 6) + 1);
  const currentOverData = overBuckets.get(currentOverNumber);
  const lastOverData = overSummaries.length > 0 ? overSummaries[overSummaries.length - 1] : null;
  const thisOverPills =
    currentOverData?.pills ?? (lastOverData && legalBalls > 0 && legalBalls % 6 === 0 ? overBuckets.get(lastOverData.over)?.pills ?? [] : []);

  const maxBowlerQuota = Math.max(1, Math.ceil(maxOvers / 5));
  let nextContext: NextDeliveryContext | null = null;
  let nextOverBowler: PlayerInfo | null = null;

  if (!completed) {
    const activeOver = Math.floor(legalBalls / 6) + 1;
    const activeOverData = overBuckets.get(activeOver);
    const deliveryIndexInOver = (activeOverData?.pills.length ?? 0) + 1;
    const ballInOver = (legalBalls % 6) + 1;

    let bowler: PlayerInfo;
    if (activeOverData && activeOverData.pills.length > 0 && currentOverBowlerId) {
      bowler = bowlingTeam.squad.find((p) => p.id === currentOverBowlerId) || bowlingTeam.squad[bowlingTeam.squad.length - 1];
    } else {
      bowler = pickBowlerForOver(bowlingTeam, activeOver, lastCompletedOverBowlerId, bowlerCompletedOvers, maxBowlerQuota);
    }
    nextOverBowler = pickBowlerForOver(bowlingTeam, activeOver + 1, bowler.id, bowlerCompletedOvers, maxBowlerQuota);

    nextContext = {
      innings,
      over: activeOver,
      ballInOver,
      deliveryIndexInOver,
      battingTeam,
      bowlingTeam,
      striker,
      nonStriker,
      bowler,
      currentRuns: runs,
      currentWickets: wickets,
      currentLegalBalls: legalBalls,
      target,
    };
  }

  const strikerStat = battingList.find((b) => b.playerId === striker.id && !b.isOut) || null;
  const nonStrikerStat = battingList.find((b) => b.playerId === nonStriker.id && !b.isOut) || null;
  const activeBowlerStat = bowlingList.find((b) => b.isCurrentBowler) || bowlingList[bowlingList.length - 1] || null;

  const scorecard: InningsScorecard = {
    innings,
    battingTeam: battingTeam.name,
    battingShort: battingTeam.shortName,
    bowlingTeam: bowlingTeam.name,
    bowlingShort: bowlingTeam.shortName,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    fours,
    sixes,
    dots,
    striker: strikerStat,
    nonStriker: nonStrikerStat,
    currentBowler: activeBowlerStat,
    nextOverBowler,
    currentPartnership: { runs: partnershipRuns, balls: partnershipBalls },
    batting: battingList,
    bowling: bowlingList,
    fallOfWickets,
    overSummaries,
    recentBalls: ordered.slice(-24).reverse(),
    thisOverPills,
    completed,
  };

  return { scorecard, nextContext };
}

export function computeWinProbability(
  match: MatchRecord,
  inn1: InningsScorecard,
  inn2: InningsScorecard | null
): { teamA: number; teamB: number } {
  const maxBalls = match.maxOvers * 6;
  if (!inn2 || (inn2.legalBalls === 0 && !inn1.completed)) {
    // First innings heuristic based on projected score vs par (8.5 RPO)
    const parRate = 8.5;
    const progress = inn1.legalBalls / maxBalls;
    const crr = inn1.legalBalls > 0 ? inn1.runRate : parRate;
    const wicketPenalty = inn1.wickets * 2.8;
    const delta = (crr - parRate) * (2 + progress * 4) - wicketPenalty + 5;
    const teamA = Math.round(Math.max(15, Math.min(85, 50 + delta)));
    return { teamA, teamB: 100 - teamA };
  }

  const target = inn1.runs + 1;
  if (inn2.runs >= target) return { teamA: 0, teamB: 100 };
  if (inn2.completed && inn2.runs < target - 1) return { teamA: 100, teamB: 0 };
  if (inn2.completed && inn2.runs === target - 1) return { teamA: 50, teamB: 50 };

  const runsNeeded = target - inn2.runs;
  const ballsRem = Math.max(1, maxBalls - inn2.legalBalls);
  const rrr = (runsNeeded * 6) / ballsRem;
  const wicketsInHand = Math.max(0, 10 - inn2.wickets);
  const crr = inn2.legalBalls > 0 ? inn2.runRate : 8.0;

  // Chasing team (Team B) advantage when rrr <= 9 and wickets in hand high
  const pressure = (rrr - 8.8) * 6.5 - (wicketsInHand - 5) * 4.5 + (rrr - crr) * 2.2;
  const teamB = Math.round(Math.max(4, Math.min(96, 55 - pressure)));
  return { teamA: 100 - teamB, teamB };
}

export function deriveMatchScorecard(
  match: MatchRecord,
  cycleBalls: BallEvent[],
  inningsSummaries: InningsSummaryRecord[] = []
): {
  scorecard: MatchScorecard;
  nextContext: NextDeliveryContext | null;
  innings1JustCompleted: boolean;
  matchJustCompleted: boolean;
} {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1Res = deriveInningsScorecard(1, match.teamA, match.teamB, inn1Balls, match.maxOvers, null);
  const target = inn1Res.scorecard.completed ? inn1Res.scorecard.runs + 1 : null;

  let inn2Res: ReturnType<typeof deriveInningsScorecard> | null = null;
  if (inn1Res.scorecard.completed || inn2Balls.length > 0) {
    inn2Res = deriveInningsScorecard(2, match.teamB, match.teamA, inn2Balls, match.maxOvers, target);
  }

  const currentInnings: 1 | 2 = inn1Res.scorecard.completed ? 2 : 1;
  const activeInn = currentInnings === 1 ? inn1Res.scorecard : inn2Res!.scorecard;
  const nextContext = currentInnings === 1 ? inn1Res.nextContext : inn2Res!.nextContext;

  // Determine next predictable (innings, over)
  let nextPredictable: { innings: 1 | 2; over: number } | null = null;
  if (currentInnings === 1) {
    const startedOversInn1 = new Set(inn1Balls.map((b) => b.over));
    let candidate = 1;
    while (candidate <= match.maxOvers && startedOversInn1.has(candidate)) {
      candidate++;
    }
    if (candidate <= match.maxOvers) {
      nextPredictable = { innings: 1, over: candidate };
    } else {
      nextPredictable = { innings: 2, over: 1 };
    }
  } else if (!inn2Res?.scorecard.completed) {
    const startedOversInn2 = new Set(inn2Balls.map((b) => b.over));
    let candidate = 1;
    while (candidate <= match.maxOvers && startedOversInn2.has(candidate)) {
      candidate++;
    }
    if (candidate <= match.maxOvers) {
      nextPredictable = { innings: 2, over: candidate };
    }
  }

  let status: MatchRecord['status'] = 'live';
  let resultText: string | null = null;
  if (inn2Res?.scorecard.completed && target !== null) {
    status = 'completed';
    if (inn2Res.scorecard.runs >= target) {
      const wicketsLeft = 10 - inn2Res.scorecard.wickets;
      resultText = `${match.teamB.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (inn2Res.scorecard.runs === target - 1) {
      resultText = 'Match Tied!';
    } else {
      const runMargin = target - 1 - inn2Res.scorecard.runs;
      resultText = `${match.teamA.name} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
    }
  } else if (inn1Res.scorecard.completed && inn2Balls.length === 0) {
    status = 'innings_break';
  }

  const maxBalls = match.maxOvers * 6;
  const runsNeeded = target !== null && inn2Res ? Math.max(0, target - inn2Res.scorecard.runs) : null;
  const ballsRemaining = target !== null && inn2Res ? Math.max(0, maxBalls - inn2Res.scorecard.legalBalls) : null;
  const requiredRunRate =
    runsNeeded !== null && ballsRemaining !== null && ballsRemaining > 0 && !inn2Res?.scorecard.completed
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : null;

  const currentOver = activeInn.overSummaries.length > 0 ? activeInn.overSummaries[activeInn.overSummaries.length - 1].over : 0;

  const scorecard: MatchScorecard = {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    maxOvers: match.maxOvers,
    status,
    cycle: match.currentCycle,
    currentInnings,
    currentOver,
    nextPredictable,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    winProbability: computeWinProbability(match, inn1Res.scorecard, inn2Res?.scorecard ?? null),
    resultText,
    innings1: inn1Res.scorecard,
    innings2: inn2Res?.scorecard ?? null,
    lastSeq: match.lastSeq,
    inningsSummaries,
  };

  return {
    scorecard,
    nextContext,
    innings1JustCompleted: inn1Res.scorecard.completed,
    matchJustCompleted: Boolean(inn2Res?.scorecard.completed),
  };
}
