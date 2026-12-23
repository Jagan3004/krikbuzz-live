import crypto from 'node:crypto';
import { Router } from 'express';
import { AuthenticatedRequest, createAuthMiddleware } from '../auth/authService.js';
import { EventBus } from '../bus/eventBus.js';
import { deriveMatchScorecard } from '../cricket/engine.js';
import { ConflictError, Store } from '../db/store.js';
import { PredictionBucket } from '../types.js';

const VALID_BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function createPredictionsRouter(store: Store, bus: EventBus, jwtSecret: string): Router {
  const router = Router({ mergeParams: true });
  const { requireAuth, optionalAuth } = createAuthMiddleware(store, jwtSecret);

  router.get('/', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const matchId = String((req.params as Record<string, string>).id || '');
    const match = await store.getMatchById(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const [cycleBalls, summaries] = await Promise.all([
      store.getCycleBalls(match.id, match.currentCycle),
      store.getInningsSummaries(match.id, match.currentCycle),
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

    const predictions = req.user
      ? await store.getUserPredictions(match.id, req.user.id, match.currentCycle)
      : [];

    res.json({
      predictions,
      crowd,
      nextPredictable: scorecard.nextPredictable,
    });
  });

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const matchId = String((req.params as Record<string, string>).id || '');
    const match = await store.getMatchById(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const inningsNum = Number(req.body?.innings);
    const overNum = Number(req.body?.over);
    const bucket = req.body?.bucket as PredictionBucket;

    if (inningsNum !== 1 && inningsNum !== 2) {
      res.status(400).json({ error: 'innings must be 1 or 2' });
      return;
    }
    if (!Number.isInteger(overNum) || overNum < 1 || overNum > match.maxOvers) {
      res.status(400).json({ error: `over must be an integer between 1 and ${match.maxOvers}` });
      return;
    }
    if (!VALID_BUCKETS.includes(bucket)) {
      res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", or "11+"' });
      return;
    }

    const cycleBalls = await store.getCycleBalls(match.id, match.currentCycle);
    const { scorecard } = deriveMatchScorecard(match, cycleBalls);

    // Lock if match completed or innings/over has already started
    if (scorecard.status === 'completed') {
      res.status(409).json({ error: 'Match cycle has completed; wait for next cycle to predict' });
      return;
    }

    if (inningsNum < scorecard.currentInnings) {
      res.status(409).json({ error: `Innings ${inningsNum} has already finished` });
      return;
    }

    const started = await store.hasOverStarted(match.id, match.currentCycle, inningsNum, overNum);
    if (started) {
      res.status(409).json({
        error: `Over ${overNum} (Innings ${inningsNum}) has already started and predictions are locked`,
        nextPredictable: scorecard.nextPredictable,
      });
      return;
    }

    try {
      const prediction = await store.createPrediction({
        id: crypto.randomUUID(),
        userId: req.user!.id,
        userName: req.user!.name,
        matchId: match.id,
        cycle: match.currentCycle,
        innings: inningsNum,
        over: overNum,
        bucket,
      });

      const crowd = await store.getCrowdDistribution(match.id, match.currentCycle, inningsNum, overNum);
      await bus.publish(match.id, { type: 'crowd', matchId: match.id, crowd });

      // Broadcast updated leaderboard (adds new predictor entry if first prediction)
      const leaderboard = await store.getLeaderboard(match.id);
      await bus.publish(match.id, { type: 'leaderboard', matchId: match.id, leaderboard });

      res.status(201).json({ prediction, crowd });
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to store prediction' });
    }
  });

  return router;
}
