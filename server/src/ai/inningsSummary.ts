import crypto from 'node:crypto';
import { BallEvent, InningsScorecard, InningsSummaryRecord, MatchScorecard } from '../types.js';
import { LlmClient } from './llmClient.js';

export function buildDeterministicInningsSummary(
  matchId: string,
  cycle: number,
  inn: InningsScorecard,
  target: number | null,
  resultText: string | null
): InningsSummaryRecord {
  const topBat = [...inn.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];
  const biggestOver = [...inn.overSummaries].sort((a, b) => b.runs - a.runs)[0];

  const highlights: string[] = [];
  if (topBat) {
    highlights.push(
      `Batting anchor: ${topBat.name} top-scored with ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes).`
    );
  } else {
    highlights.push(`${inn.battingTeam} posted ${inn.runs}/${inn.wickets} across ${inn.overs} overs.`);
  }

  if (topBowl) {
    highlights.push(
      `Pick of the bowlers: ${topBowl.name} finished with ${topBowl.wickets}/${topBowl.runsConceded} in ${topBowl.overs} overs (Econ ${topBowl.economy}).`
    );
  } else {
    highlights.push(`Boundary count: ${inn.fours} fours and ${inn.sixes} sixes struck in the innings.`);
  }

  if (biggestOver) {
    highlights.push(
      `Momentum surge: Over ${biggestOver.over} yielded ${biggestOver.runs} runs (${biggestOver.balls.join(' ')}).`
    );
  } else {
    highlights.push(`Run rate finished at ${inn.runRate} runs per over with ${inn.extras.total} extras.`);
  }

  const summaryText =
    inn.innings === 1
      ? `${inn.battingTeam} finished Innings 1 at ${inn.runs}/${inn.wickets} (${inn.overs} ov, RR ${inn.runRate}), setting a target of ${inn.runs + 1}.`
      : `${inn.battingTeam} closed Innings 2 at ${inn.runs}/${inn.wickets} (${inn.overs} ov)${target ? ` chasing ${target}` : ''}${resultText ? ` — ${resultText}.` : '.'}`;

  return {
    id: crypto.randomUUID(),
    matchId,
    cycle,
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    totalRuns: inn.runs,
    totalWickets: inn.wickets,
    oversStr: inn.overs,
    summaryText,
    highlights: highlights.slice(0, 3),
    source: 'grounded-local',
    createdAt: new Date().toISOString(),
  };
}

export async function generateInningsSummary(
  scorecard: MatchScorecard,
  innings: 1 | 2,
  _cycleBalls: BallEvent[],
  llm: LlmClient
): Promise<InningsSummaryRecord> {
  const inn = innings === 1 ? scorecard.innings1 : scorecard.innings2!;
  const fallback = buildDeterministicInningsSummary(
    scorecard.matchId,
    scorecard.cycle,
    inn,
    scorecard.target,
    scorecard.resultText
  );

  if (!llm.isConfigured) {
    return fallback;
  }

  const facts = {
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: inn.overs,
    runRate: inn.runRate,
    fours: inn.fours,
    sixes: inn.sixes,
    extras: inn.extras.total,
    target: innings === 1 ? inn.runs + 1 : scorecard.target,
    resultText: scorecard.resultText,
    batting: inn.batting.slice(0, 5).map((b) => ({ name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes })),
    bowling: inn.bowling.slice(0, 5).map((bw) => ({ name: bw.name, overs: bw.overs, wickets: bw.wickets, runsConceded: bw.runsConceded })),
    oversSummary: inn.overSummaries.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wickets })),
  };

  const completion = await llm.complete(
    [
      {
        role: 'system',
        content:
          'Summarize this completed cricket innings using ONLY the provided INNINGS_FACTS JSON. Never invent numbers. Output strict JSON: {"summaryText": "one concise sentence", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}.',
      },
      {
        role: 'user',
        content: `INNINGS_FACTS:\n${JSON.stringify(facts)}`,
      },
    ],
    { maxTokens: 240, temperature: 0.2, timeoutMs: 4500 }
  );

  if (!completion) return fallback;

  try {
    const match = completion.text.match(/\{[\s\S]*\}/);
    if (!match) return fallback;
    const parsed = JSON.parse(match[0]) as { summaryText?: string; highlights?: string[] };
    if (
      typeof parsed.summaryText !== 'string' ||
      !Array.isArray(parsed.highlights) ||
      parsed.highlights.length !== 3
    ) {
      return fallback;
    }

    const allowed = new Set<string>(JSON.stringify(facts).match(/\b\d+(?:\.\d+)?\b/g) || []);
    allowed.add('1');
    allowed.add('2');
    const allText = `${parsed.summaryText} ${parsed.highlights.join(' ')}`;
    const cited = allText.match(/\b\d+(?:\.\d+)?\b/g) || [];
    if (!cited.every((n) => allowed.has(n))) {
      return fallback;
    }

    return {
      ...fallback,
      summaryText: parsed.summaryText.trim(),
      highlights: parsed.highlights.map((h) => String(h).trim()),
      source: 'ai',
    };
  } catch {
    return fallback;
  }
}
