import { BallEvent, BatterStat, BowlerStat, InningsScorecard, MatchScorecard } from '../types.js';
import { LlmClient } from './llmClient.js';

export interface VerifiedMatchFactPack {
  matchId: string;
  title: string;
  venue: string;
  format: string;
  status: string;
  currentInnings: 1 | 2;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  resultText: string | null;
  innings1: {
    battingTeam: string;
    bowlingTeam: string;
    score: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    extras: InningsScorecard['extras'];
    fours: number;
    sixes: number;
    topScorer: { name: string; runs: number; balls: number } | null;
    topWicketTaker: { name: string; wickets: number; runsConceded: number; overs: string } | null;
    batting: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; status: string }>;
    bowling: Array<{ name: string; overs: string; runsConceded: number; wickets: number; economy: number }>;
    oversBreakdown: Array<{ over: number; runs: number; wickets: number }>;
    fallOfWickets: InningsScorecard['fallOfWickets'];
  };
  innings2: {
    battingTeam: string;
    bowlingTeam: string;
    score: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    extras: InningsScorecard['extras'];
    fours: number;
    sixes: number;
    topScorer: { name: string; runs: number; balls: number } | null;
    topWicketTaker: { name: string; wickets: number; runsConceded: number; overs: string } | null;
    batting: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; status: string }>;
    bowling: Array<{ name: string; overs: string; runsConceded: number; wickets: number; economy: number }>;
    oversBreakdown: Array<{ over: number; runs: number; wickets: number }>;
    fallOfWickets: InningsScorecard['fallOfWickets'];
  } | null;
  overallTopScorer: { name: string; team: string; runs: number; balls: number } | null;
  overallTopWicketTaker: { name: string; team: string; wickets: number; runsConceded: number; overs: string } | null;
  recentBalls: Array<{ seq: number; innings: 1 | 2; overs: string; bowler: string; batter: string; runs: number; isWicket: boolean; commentary: string }>;
}

function topScorerOf(inn: InningsScorecard): { name: string; runs: number; balls: number } | null {
  if (inn.batting.length === 0) return null;
  const sorted = [...inn.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  return { name: sorted[0].name, runs: sorted[0].runs, balls: sorted[0].balls };
}

function topWicketTakerOf(inn: InningsScorecard): { name: string; wickets: number; runsConceded: number; overs: string } | null {
  if (inn.bowling.length === 0) return null;
  const sorted = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
  return {
    name: sorted[0].name,
    wickets: sorted[0].wickets,
    runsConceded: sorted[0].runsConceded,
    overs: sorted[0].overs,
  };
}

function summarizeInningsForPack(inn: InningsScorecard) {
  return {
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    score: `${inn.runs}/${inn.wickets} (${inn.overs} ov)`,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: inn.overs,
    runRate: inn.runRate,
    extras: inn.extras,
    fours: inn.fours,
    sixes: inn.sixes,
    topScorer: topScorerOf(inn),
    topWicketTaker: topWicketTakerOf(inn),
    batting: inn.batting.map((b: BatterStat) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      status: b.isOut ? b.dismissalText : 'not out',
    })),
    bowling: inn.bowling.map((bw: BowlerStat) => ({
      name: bw.name,
      overs: bw.overs,
      runsConceded: bw.runsConceded,
      wickets: bw.wickets,
      economy: bw.economy,
    })),
    oversBreakdown: inn.overSummaries.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wickets })),
    fallOfWickets: inn.fallOfWickets,
  };
}

export function buildVerifiedFactPack(scorecard: MatchScorecard, cycleBalls: BallEvent[]): VerifiedMatchFactPack {
  const inn1Top = topScorerOf(scorecard.innings1);
  const inn2Top = scorecard.innings2 ? topScorerOf(scorecard.innings2) : null;
  let overallTopScorer: VerifiedMatchFactPack['overallTopScorer'] = inn1Top
    ? { ...inn1Top, team: scorecard.innings1.battingTeam }
    : null;
  if (inn2Top && (!overallTopScorer || inn2Top.runs > overallTopScorer.runs)) {
    overallTopScorer = { ...inn2Top, team: scorecard.innings2!.battingTeam };
  }

  const inn1Bowler = topWicketTakerOf(scorecard.innings1);
  const inn2Bowler = scorecard.innings2 ? topWicketTakerOf(scorecard.innings2) : null;
  let overallTopWicketTaker: VerifiedMatchFactPack['overallTopWicketTaker'] = inn1Bowler
    ? { ...inn1Bowler, team: scorecard.innings1.bowlingTeam }
    : null;
  if (
    inn2Bowler &&
    (!overallTopWicketTaker ||
      inn2Bowler.wickets > overallTopWicketTaker.wickets ||
      (inn2Bowler.wickets === overallTopWicketTaker.wickets &&
        inn2Bowler.runsConceded < overallTopWicketTaker.runsConceded))
  ) {
    overallTopWicketTaker = { ...inn2Bowler, team: scorecard.innings2!.bowlingTeam };
  }

  return {
    matchId: scorecard.matchId,
    title: scorecard.title,
    venue: scorecard.venue,
    format: scorecard.format,
    status: scorecard.status,
    currentInnings: scorecard.currentInnings,
    target: scorecard.target,
    runsNeeded: scorecard.runsNeeded,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    resultText: scorecard.resultText,
    innings1: summarizeInningsForPack(scorecard.innings1),
    innings2: scorecard.innings2 ? summarizeInningsForPack(scorecard.innings2) : null,
    overallTopScorer,
    overallTopWicketTaker,
    recentBalls: cycleBalls.slice(-10).map((b) => ({
      seq: b.seq,
      innings: b.innings,
      overs: b.oversStr,
      bowler: b.bowlerName,
      batter: b.strikerName,
      runs: b.totalRuns,
      isWicket: b.isWicket,
      commentary: b.commentary,
    })),
  };
}

export function extractAllowedNumbers(factPack: VerifiedMatchFactPack): Set<string> {
  const serialized = JSON.stringify(factPack);
  const nums = new Set<string>(serialized.match(/\b\d+(?:\.\d+)?\b/g) || []);
  // Also allow integer versions of decimals / innings ordinals 1, 2
  nums.add('1');
  nums.add('2');
  for (const n of Array.from(nums)) {
    if (n.includes('.')) {
      const [whole, frac] = n.split('.');
      nums.add(whole);
      if (frac) nums.add(frac);
    }
  }
  return nums;
}

export function verifyAnswerNumbersAgainstFacts(answer: string, factPack: VerifiedMatchFactPack): boolean {
  const allowed = extractAllowedNumbers(factPack);
  const cited = answer.match(/\b\d+(?:\.\d+)?\b/g) || [];
  return cited.every((num) => allowed.has(num));
}

const UNANSWERABLE_TOPICS = [
  /\b(career|odi|test\s+average|world\s+cup\s+history|ipl\s+titles|net\s+worth|salary|age|birthday|wife|married|coach|captain\s+record)\b/i,
  /\b(weather|rain|temperature|humidity|wind|dew|pitch\s+moisture|umpire|referee|crowd\s+size|attendance|viewers|ticket\s+price|tv\s+rating)\b/i,
  /\b(who\s+will\s+win|predict\s+winner|betting\s+odds|future|next\s+year|next\s+match|tomorrow|yesterday)\b/i,
];

function deterministicAnswer(question: string, scorecard: MatchScorecard, pack: VerifiedMatchFactPack): {
  answer: string;
  grounded: boolean;
  refused: boolean;
} {
  const q = question.trim().toLowerCase();

  if (!q) {
    return { answer: 'Please ask a specific question about the current match.', grounded: true, refused: true };
  }

  for (const pattern of UNANSWERABLE_TOPICS) {
    if (pattern.test(q)) {
      return {
        answer:
          'I cannot answer that from the stored match data. Only live ball-by-ball deliveries, batting/bowling scorecards, extras, overs, and match venue/title are recorded here.',
        grounded: true,
        refused: true,
      };
    }
  }

  const activeInn = scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
  const allBatters = [
    ...scorecard.innings1.batting.map((b) => ({ ...b, innings: 1, team: scorecard.innings1.battingTeam })),
    ...(scorecard.innings2?.batting.map((b) => ({ ...b, innings: 2, team: scorecard.innings2!.battingTeam })) || []),
  ];
  const allBowlers = [
    ...scorecard.innings1.bowling.map((b) => ({ ...b, innings: 1, team: scorecard.innings1.bowlingTeam })),
    ...(scorecard.innings2?.bowling.map((b) => ({ ...b, innings: 2, team: scorecard.innings2!.bowlingTeam })) || []),
  ];

  // Check if user asks about a specific player in the match
  const matchedBatter = allBatters.find((b) => {
    const clean = b.name.toLowerCase();
    const last = clean.split('.').pop()?.trim() || clean;
    return q.includes(clean) || (last.length >= 3 && q.includes(last));
  });
  const matchedBowler = allBowlers.find((b) => {
    const clean = b.name.toLowerCase();
    const last = clean.split('.').pop()?.trim() || clean;
    return q.includes(clean) || (last.length >= 3 && q.includes(last));
  });

  if (matchedBatter && (q.includes('score') || q.includes('run') || q.includes('bat') || q.includes('stat') || q.includes('out') || !matchedBowler)) {
    return {
      answer: `${matchedBatter.name} (${matchedBatter.team}, Innings ${matchedBatter.innings}) has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}) — ${matchedBatter.isOut ? matchedBatter.dismissalText : 'not out'}.`,
      grounded: true,
      refused: false,
    };
  }

  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} (${matchedBowler.team}) has bowled ${matchedBowler.overs} overs, conceding ${matchedBowler.runsConceded} runs for ${matchedBowler.wickets} wicket${matchedBowler.wickets === 1 ? '' : 's'} (economy ${matchedBowler.economy}).`,
      grounded: true,
      refused: false,
    };
  }

  // Top scorer / highest run getter
  if (/(top\s+scorer|highest\s+scorer|most\s+runs|leading\s+run|best\s+batsman|best\s+batter)/.test(q)) {
    if (!pack.overallTopScorer) {
      return {
        answer: 'No deliveries have been bowled yet in this match, so there is no top scorer yet.',
        grounded: true,
        refused: false,
      };
    }
    const ts = pack.overallTopScorer;
    return {
      answer: `${ts.name} (${ts.team}) is the top scorer with ${ts.runs} runs off ${ts.balls} balls.`,
      grounded: true,
      refused: false,
    };
  }

  // Top wicket taker / best bowler
  if (/(most\s+wickets|top\s+wicket|leading\s+wicket|best\s+bowler|highest\s+wickets)/.test(q)) {
    if (!pack.overallTopWicketTaker) {
      return {
        answer: 'No overs have been bowled yet, so bowling figures are not available yet.',
        grounded: true,
        refused: false,
      };
    }
    const tb = pack.overallTopWicketTaker;
    return {
      answer: `${tb.name} (${tb.team}) leads the bowling with ${tb.wickets} wicket${tb.wickets === 1 ? '' : 's'} for ${tb.runsConceded} runs in ${tb.overs} overs.`,
      grounded: true,
      refused: false,
    };
  }

  // Specific over lookup ("over 3", "last over")
  const overMatch = q.match(/\bover\s+(\d+)\b/);
  if (overMatch) {
    const overNum = Number(overMatch[1]);
    const ov = activeInn.overSummaries.find((o) => o.over === overNum) || scorecard.innings1.overSummaries.find((o) => o.over === overNum);
    if (!ov) {
      return {
        answer: `Over ${overNum} has not been bowled yet in the current innings (${activeInn.overs} overs completed).`,
        grounded: true,
        refused: false,
      };
    }
    return {
      answer: `In Over ${ov.over}, ${ov.runs} runs were scored and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} fell (${ov.balls.join(' ')}).`,
      grounded: true,
      refused: false,
    };
  }

  if (/\blast\s+over\b/.test(q)) {
    const lastOv = activeInn.overSummaries[activeInn.overSummaries.length - 1];
    if (!lastOv) {
      return { answer: 'No overs have been bowled yet.', grounded: true, refused: false };
    }
    return {
      answer: `In Over ${lastOv.over} (${lastOv.completed ? 'completed' : 'in progress'}), ${lastOv.runs} runs and ${lastOv.wickets} wicket${lastOv.wickets === 1 ? '' : 's'} occurred (${lastOv.balls.join(' ')}).`,
      grounded: true,
      refused: false,
    };
  }

  // Sixes & fours
  if (/\b(six|sixes|6s|four|fours|4s|boundar)\b/.test(q)) {
    const total4 = scorecard.innings1.fours + (scorecard.innings2?.fours ?? 0);
    const total6 = scorecard.innings1.sixes + (scorecard.innings2?.sixes ?? 0);
    return {
      answer: `Across the match so far, ${total4} fours and ${total6} sixes have been hit (${activeInn.battingTeam} currently has ${activeInn.fours} fours and ${activeInn.sixes} sixes).`,
      grounded: true,
      refused: false,
    };
  }

  // Extras
  if (/\bextras?\b|\bwide|\bno\s*ball/.test(q)) {
    const ex = activeInn.extras;
    return {
      answer: `${activeInn.battingTeam} has received ${ex.total} extras (${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, ${ex.legByes} leg-byes).`,
      grounded: true,
      refused: false,
    };
  }

  // Partnership
  if (/\bpartnership\b/.test(q)) {
    const p = activeInn.currentPartnership;
    const s1 = activeInn.striker?.name || 'Striker';
    const s2 = activeInn.nonStriker?.name || 'Non-striker';
    return {
      answer: `The current partnership between ${s1} and ${s2} is ${p.runs} runs off ${p.balls} balls.`,
      grounded: true,
      refused: false,
    };
  }

  // Target / required run rate / score / run rate
  if (/\b(score|run\s*rate|target|need|chase|require|wickets|overs|summary|status|who\s+is\s+batting|crease)\b/.test(q)) {
    const base = `${activeInn.battingTeam} is ${activeInn.runs}/${activeInn.wickets} in ${activeInn.overs} overs (CRR ${activeInn.runRate}).`;
    const chase =
      scorecard.target !== null && scorecard.runsNeeded !== null && scorecard.ballsRemaining !== null
        ? ` Target is ${scorecard.target}; ${scorecard.runsNeeded} needed from ${scorecard.ballsRemaining} balls (RRR ${scorecard.requiredRunRate ?? 0}).`
        : '';
    const batters =
      activeInn.striker && activeInn.nonStriker
        ? ` At the crease: ${activeInn.striker.name} ${activeInn.striker.runs}(${activeInn.striker.balls}) and ${activeInn.nonStriker.name} ${activeInn.nonStriker.runs}(${activeInn.nonStriker.balls}).`
        : '';
    return {
      answer: `${base}${chase}${batters}`.trim(),
      grounded: true,
      refused: false,
    };
  }

  // Fall of wickets
  if (/\bfall\s+of\s+wickets|who\s+got\s+out|dismissals?\b/.test(q)) {
    if (activeInn.fallOfWickets.length === 0) {
      return {
        answer: `No wickets have fallen in ${activeInn.battingTeam}'s innings yet (${activeInn.runs}/0 in ${activeInn.overs} overs).`,
        grounded: true,
        refused: false,
      };
    }
    const list = activeInn.fallOfWickets
      .map((f) => `${f.wicketNumber}-${f.score} (${f.batterName}, ${f.over} ov)`)
      .join('; ');
    return {
      answer: `Fall of wickets for ${activeInn.battingTeam}: ${list}.`,
      grounded: true,
      refused: false,
    };
  }

  // Default refusal for questions not clearly grounded in stored match data
  return {
    answer:
      'I can only answer questions grounded in the stored match scorecard and ball-by-ball log (such as scores, top scorer, top wicket-taker, over breakdowns, extras, boundaries, and player stats). That question cannot be answered from the available match data.',
    grounded: true,
    refused: true,
  };
}

export async function answerMatchQuestion(
  question: string,
  scorecard: MatchScorecard,
  cycleBalls: BallEvent[],
  llm: LlmClient
): Promise<{ answer: string; grounded: boolean; refused: boolean; source: 'ai' | 'grounded-local' }> {
  const factPack = buildVerifiedFactPack(scorecard, cycleBalls);
  const local = deterministicAnswer(question, scorecard, factPack);

  // If deterministic gate flagged unanswerable topic, refuse immediately without LLM guessing
  if (local.refused && UNANSWERABLE_TOPICS.some((rx) => rx.test(question))) {
    return { ...local, source: 'grounded-local' };
  }

  if (!llm.isConfigured) {
    return { ...local, source: 'grounded-local' };
  }

  const completion = await llm.complete(
    [
      {
        role: 'system',
        content: [
          'You are the "Ask the Match" grounded cricket Q&A assistant.',
          'STRICT RULES:',
          '1. Answer ONLY using facts and numbers explicitly present in the MATCH_FACTS JSON.',
          '2. NEVER invent, estimate, or pull numbers from general knowledge (no career stats, weather, crowd counts, or predictions).',
          '3. If the MATCH_FACTS JSON does not contain the answer (or asks about players/teams/events not in MATCH_FACTS), explicitly refuse by saying the stored match data does not contain that information.',
          '4. Keep answers concise (1-3 sentences).',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `MATCH_FACTS:\n${JSON.stringify(factPack)}\n\nQUESTION: ${question}`,
      },
    ],
    { maxTokens: 180, temperature: 0.1, timeoutMs: 4500 }
  );

  if (!completion) {
    return { ...local, source: 'grounded-local' };
  }

  const answerText = completion.text.trim();
  // Code-level anti-hallucination verifier: ensure every number in LLM answer exists in MATCH_FACTS
  if (!verifyAnswerNumbersAgainstFacts(answerText, factPack)) {
    return { ...local, source: 'grounded-local' };
  }

  return {
    answer: answerText,
    grounded: true,
    refused: false,
    source: 'ai',
  };
}
