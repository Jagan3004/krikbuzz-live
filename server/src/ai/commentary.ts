import { BallEvent } from '../types.js';
import { LlmClient } from './llmClient.js';

export function buildInstantBallCommentary(ball: Omit<BallEvent, 'commentary' | 'commentarySource'>): string {
  const prefix = `${ball.oversStr} ${ball.bowlerName} to ${ball.strikerName}`;
  const speedPart = ball.ballSpeedKph ? ` (${ball.ballSpeedKph} kph)` : '';

  if (ball.isWicket) {
    const typeLabel =
      ball.wicketType === 'bowled'
        ? 'BOWLED HIM! Castles the stumps'
        : ball.wicketType === 'caught'
        ? 'OUT! Caught in the deep'
        : ball.wicketType === 'lbw'
        ? 'LBW! Dead in front and finger goes up'
        : ball.wicketType === 'stumped'
        ? 'STUMPED! Quick work behind the stumps'
        : 'RUN OUT! Direct hit catches the batter short';
    return `${prefix}, ${typeLabel}! ${ball.dismissedPlayerName ?? ball.strikerName} departs (${ball.scoreRuns}/${ball.scoreWickets}).`;
  }

  if (ball.extraType === 'WD') {
    return `${prefix}, WIDE${ball.totalRuns > 1 ? ` + ${ball.totalRuns - 1}` : ''}! Drifts down the leg side, ${ball.totalRuns} extra${ball.totalRuns > 1 ? 's' : ''}.`;
  }
  if (ball.extraType === 'NB') {
    return `${prefix}, NO BALL! Overstepped; ${ball.runsOffBat > 0 ? `${ball.runsOffBat} off the bat, ` : ''}${ball.totalRuns} added.`;
  }
  if (ball.extraType === 'B' || ball.extraType === 'LB') {
    const label = ball.extraType === 'B' ? 'bye' : 'leg bye';
    return `${prefix}, ${ball.totalRuns} ${label}${ball.totalRuns > 1 ? 's' : ''}, sneaks through for quick runs.`;
  }

  const shot = ball.shotType ? `${ball.shotType} ` : '';
  if (ball.runsOffBat === 6) {
    return `${prefix}${speedPart}, SIX! Massive ${shot}into the stands!`;
  }
  if (ball.runsOffBat === 4) {
    return `${prefix}${speedPart}, FOUR! Crisp ${shot}races across the turf to the ropes.`;
  }
  if (ball.runsOffBat === 0) {
    return `${prefix}${speedPart}, no run. Tight line and defended back cleanly.`;
  }
  return `${prefix}${speedPart}, ${ball.runsOffBat} run${ball.runsOffBat > 1 ? 's' : ''}, ${shot}worked into the gap.`;
}

function extractNumbers(text: string): string[] {
  return text.match(/\b\d+(?:\.\d+)?\b/g) || [];
}

export async function generateGroundedBallCommentary(
  ball: BallEvent,
  llm: LlmClient
): Promise<{ commentary: string; source: BallEvent['commentarySource'] }> {
  const sealedPayload = {
    overs: ball.oversStr,
    innings: ball.innings,
    bowler: ball.bowlerName,
    batter: ball.strikerName,
    runsOffBat: ball.runsOffBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedPlayerName,
    shotType: ball.shotType,
    ballSpeedKph: ball.ballSpeedKph,
    scoreAfterBall: `${ball.scoreRuns}/${ball.scoreWickets}`,
  };

  if (!llm.isConfigured) {
    return { commentary: ball.commentary, source: 'grounded-local' };
  }

  const completion = await llm.complete(
    [
      {
        role: 'system',
        content:
          'You are a crisp live cricket commentator. Write EXACTLY ONE vivid sentence (maximum 22 words) describing ONLY the delivery JSON provided. NEVER invent career stats, player ages, records, crowd details, or any numbers not explicitly in the JSON.',
      },
      {
        role: 'user',
        content: `Delivery JSON:\n${JSON.stringify(sealedPayload)}`,
      },
    ],
    { maxTokens: 75, temperature: 0.3, timeoutMs: 3200 }
  );

  if (!completion) {
    return { commentary: ball.commentary, source: 'grounded-local' };
  }

  const oneLine = completion.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  if (!oneLine || oneLine.length > 220) {
    return { commentary: ball.commentary, source: 'grounded-local' };
  }

  // Verify no hallucinated numbers appear outside the sealed delivery payload
  const allowedNumbers = new Set(extractNumbers(JSON.stringify(sealedPayload)));
  const cited = extractNumbers(oneLine);
  const allAllowed = cited.every((num) => allowedNumbers.has(num));
  if (!allAllowed) {
    return { commentary: ball.commentary, source: 'grounded-local' };
  }

  return { commentary: oneLine, source: 'ai' };
}
