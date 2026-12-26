import { describe, expect, it } from 'vitest';
import { answerMatchQuestion, buildVerifiedFactPack, verifyAnswerNumbersAgainstFacts } from '../../src/ai/askMatch.js';
import { LlmClient } from '../../src/ai/llmClient.js';
import { deriveMatchScorecard, formatOvers } from '../../src/cricket/engine.js';
import { createSeedMatches } from '../../src/cricket/squads.js';
import { BallEvent } from '../../src/types.js';

function makeBalls(): BallEvent[] {
  return [
    {
      id: 'b1',
      matchId: 'demo',
      seq: 1,
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 1,
      deliveryIndexInOver: 1,
      isLegal: true,
      battingTeam: 'Mumbai Mavericks',
      bowlingTeam: 'Bengaluru Strikers',
      strikerId: 'mum-1',
      strikerName: 'R. Sharma',
      nonStrikerId: 'mum-2',
      nonStrikerName: 'Y. Jaiswal',
      bowlerId: 'blr-8',
      bowlerName: 'B. Kumar',
      runsOffBat: 6,
      extraType: null,
      extraRuns: 0,
      totalRuns: 6,
      isWicket: false,
      wicketType: null,
      dismissedPlayerId: null,
      dismissedPlayerName: null,
      shotType: 'pull shot',
      ballSpeedKph: 139,
      scoreRuns: 6,
      scoreWickets: 0,
      scoreLegalBalls: 1,
      oversStr: formatOvers(1),
      commentary: 'Six over midwicket',
      commentarySource: 'live',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'b2',
      matchId: 'demo',
      seq: 2,
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 2,
      deliveryIndexInOver: 2,
      isLegal: true,
      battingTeam: 'Mumbai Mavericks',
      bowlingTeam: 'Bengaluru Strikers',
      strikerId: 'mum-1',
      strikerName: 'R. Sharma',
      nonStrikerId: 'mum-2',
      nonStrikerName: 'Y. Jaiswal',
      bowlerId: 'blr-8',
      bowlerName: 'B. Kumar',
      runsOffBat: 0,
      extraType: null,
      extraRuns: 0,
      totalRuns: 0,
      isWicket: true,
      wicketType: 'bowled',
      dismissedPlayerId: 'mum-1',
      dismissedPlayerName: 'R. Sharma',
      shotType: 'missed swing',
      ballSpeedKph: 141,
      scoreRuns: 6,
      scoreWickets: 1,
      scoreLegalBalls: 2,
      oversStr: formatOvers(2),
      commentary: 'Bowled!',
      commentarySource: 'live',
      createdAt: new Date().toISOString(),
    },
  ];
}

describe('AI Grounding & Anti-Hallucination Guardrails', () => {
  it('answers grounded questions accurately and refuses external/career questions', async () => {
    const match = createSeedMatches()[0];
    const balls = makeBalls();
    const { scorecard } = deriveMatchScorecard(match, balls);
    const llm = new LlmClient({
      geminiApiKey: null,
      geminiModel: 'gemini-2.5-flash',
      groqApiKey: null,
      groqModel: 'llama-3.1-8b-instant',
      openrouterApiKey: null,
      openrouterModel: 'google/gemini-2.0-flash-001',
      openaiApiKey: null,
      openaiBaseUrl: 'https://api.openai.com/v1',
      openaiModel: 'gpt-4o-mini',
    });

    const topRes = await answerMatchQuestion('Who is the top scorer?', scorecard, balls, llm);
    expect(topRes.refused).toBe(false);
    expect(topRes.answer).toContain('R. Sharma');
    expect(topRes.answer).toContain('6');

    const wicketRes = await answerMatchQuestion('Who took the most wickets?', scorecard, balls, llm);
    expect(wicketRes.refused).toBe(false);
    expect(wicketRes.answer).toContain('B. Kumar');
    expect(wicketRes.answer).toContain('1 wicket');

    const careerRefusal = await answerMatchQuestion("What is Rohit Sharma's career ODI average?", scorecard, balls, llm);
    expect(careerRefusal.refused).toBe(true);

    const weatherRefusal = await answerMatchQuestion('What is the stadium humidity and temperature?', scorecard, balls, llm);
    expect(weatherRefusal.refused).toBe(true);
  });

  it('rejects fabricated numbers in numeric fact-verifier', () => {
    const match = createSeedMatches()[0];
    const balls = makeBalls();
    const { scorecard } = deriveMatchScorecard(match, balls);
    const pack = buildVerifiedFactPack(scorecard, balls);

    expect(verifyAnswerNumbersAgainstFacts('R. Sharma scored 6 runs off 2 balls.', pack)).toBe(true);
    expect(verifyAnswerNumbersAgainstFacts('R. Sharma scored 87 runs off 42 balls.', pack)).toBe(false);
  });

  it('never returns free-form model text as a match statistic', async () => {
    const match = createSeedMatches()[0];
    const balls = makeBalls();
    const { scorecard } = deriveMatchScorecard(match, balls);
    const llm = { isConfigured: true, complete: async () => ({ text: 'Y. Jaiswal scored 6 runs', provider: 'groq' }) } as unknown as LlmClient;
    const result = await answerMatchQuestion('Who is the top scorer?', scorecard, balls, llm);
    expect(result.answer).toContain('R. Sharma');
    expect(result.answer).not.toContain('Y. Jaiswal scored 6');
    const unsupported = await answerMatchQuestion('What is the color of the pitch?', scorecard, balls, llm);
    expect(unsupported.refused).toBe(true);
  });
});
