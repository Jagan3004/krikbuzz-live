import { Router } from 'express';
import { deriveMatchScorecard } from '../cricket/engine.js';
import { Store } from '../db/store.js';

export function createMatchesRouter(store: Store): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const matches = await store.listMatches();
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const [cycleBalls, summaries] = await Promise.all([
          store.getCycleBalls(m.id, m.currentCycle),
          store.getInningsSummaries(m.id, m.currentCycle),
        ]);
        const { scorecard } = deriveMatchScorecard(m, cycleBalls, summaries);
        return {
          ...m,
          scorecard,
        };
      })
    );
    res.json({ matches: enriched });
  });

  router.get('/:id', async (req, res) => {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const [cycleBalls, summaries, leaderboard, recentChat] = await Promise.all([
      store.getCycleBalls(match.id, match.currentCycle),
      store.getInningsSummaries(match.id, match.currentCycle),
      store.getLeaderboard(match.id),
      store.getRecentChatMessages(match.id, 50),
    ]);
    const { scorecard } = deriveMatchScorecard(match, cycleBalls, summaries);
    const crowd = scorecard.nextPredictable
      ? await store.getCrowdDistribution(
          match.id,
          match.currentCycle,
          scorecard.nextPredictable.innings,
          scorecard.nextPredictable.over
        )
      : null;
    res.json({ match, scorecard, crowd, leaderboard, recentChat });
  });

  router.get('/:id/balls', async (req, res) => {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const sinceRaw = req.query.since;
    const sinceParsed = sinceRaw !== undefined ? Number.parseInt(String(sinceRaw), 10) : 0;
    const since = Number.isFinite(sinceParsed) && sinceParsed >= 0 ? sinceParsed : 0;

    const balls = await store.getBallsSince(match.id, since);
    res.json({ balls });
  });

  router.get('/:id/leaderboard', async (req, res) => {
    const match = await store.getMatchById(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const leaderboard = await store.getLeaderboard(match.id);
    res.json({ leaderboard });
  });

  return router;
}
