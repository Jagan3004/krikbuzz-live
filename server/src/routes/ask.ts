import { Router } from 'express';
import { answerMatchQuestion } from '../ai/askMatch.js';
import { LlmClient } from '../ai/llmClient.js';
import { deriveMatchScorecard } from '../cricket/engine.js';
import { Store } from '../db/store.js';

export function createAskRouter(store: Store, llm: LlmClient): Router {
  const router = Router({ mergeParams: true });

  router.post('/', async (req, res) => {
    const matchId = String((req.params as Record<string, string>).id || '');
    const match = await store.getMatchById(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'question is required' });
      return;
    }
    if (question.length > 400) {
      res.status(400).json({ error: 'question must be 400 characters or fewer' });
      return;
    }

    const [cycleBalls, summaries] = await Promise.all([
      store.getCycleBalls(match.id, match.currentCycle),
      store.getInningsSummaries(match.id, match.currentCycle),
    ]);
    const { scorecard } = deriveMatchScorecard(match, cycleBalls, summaries);
    const result = await answerMatchQuestion(question, scorecard, cycleBalls, llm);

    res.json({
      answer: result.answer,
      grounded: result.grounded,
      refused: result.refused,
      source: result.source,
    });
  });

  return router;
}
