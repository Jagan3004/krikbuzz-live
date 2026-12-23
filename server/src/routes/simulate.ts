import { Router } from 'express';
import { createAuthMiddleware } from '../auth/authService.js';
import { deriveMatchScorecard } from '../cricket/engine.js';
import { MatchSimulatorService, SimulateBallOverride } from '../cricket/simulator.js';
import { Store } from '../db/store.js';

export function createSimulateRouter(
  store: Store,
  simulator: MatchSimulatorService,
  jwtSecret: string
): Router {
  const router = Router({ mergeParams: true });
  const { requireAuth, requireAdmin } = createAuthMiddleware(store, jwtSecret);

  router.post('/', requireAuth, requireAdmin, async (req, res) => {
    const matchId = String((req.params as Record<string, string>).id || '');
    const match = await store.getMatchById(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const action = typeof req.body?.action === 'string' ? req.body.action : 'ball';

    if (action === 'pause' || action === 'resume') {
      const updated = await store.updateMatchState(match.id, {
        autoSimulate: action === 'resume',
      });
      res.json({ match: updated, autoSimulate: updated.autoSimulate });
      return;
    }

    if (action === 'reset') {
      const updated = await simulator.resetMatchCycle(match.id);
      const { scorecard } = deriveMatchScorecard(updated, [], []);
      res.json({ match: updated, scorecard });
      return;
    }

    if (action === 'over') {
      const balls = [];
      let lastScorecard = null;
      // Simulate until current over finishes (up to 12 deliveries max safety guard)
      const beforeBalls = await store.getCycleBalls(match.id, match.currentCycle);
      const targetInnings = match.currentInnings;
      const beforeOverCount = Math.floor(
        beforeBalls.filter((b) => b.innings === targetInnings && b.isLegal).length / 6
      );
      for (let i = 0; i < 12; i++) {
        const resBall = await simulator.simulateNextBall(match.id);
        balls.push(resBall.ball);
        lastScorecard = resBall.scorecard;
        const activeInn =
          targetInnings === 1 ? lastScorecard.innings1 : lastScorecard.innings2;
        if (
          !activeInn ||
          activeInn.completed ||
          Math.floor(activeInn.legalBalls / 6) > beforeOverCount
        ) {
          break;
        }
      }
      res.json({ ball: balls[balls.length - 1], balls, scorecard: lastScorecard });
      return;
    }

    if (action === 'complete_innings') {
      const balls = [];
      let lastScorecard = null;
      const startInnings = match.currentInnings;
      for (let i = 0; i < match.maxOvers * 7 + 10; i++) {
        const resBall = await simulator.simulateNextBall(match.id);
        balls.push(resBall.ball);
        lastScorecard = resBall.scorecard;
        if (
          (startInnings === 1 && lastScorecard.innings1.completed) ||
          (startInnings === 2 && lastScorecard.status === 'completed')
        ) {
          break;
        }
      }
      res.json({ ball: balls[balls.length - 1], balls, scorecard: lastScorecard });
      return;
    }

    const override: SimulateBallOverride | undefined =
      req.body &&
      (req.body.runs !== undefined ||
        req.body.extraType !== undefined ||
        req.body.isWicket !== undefined)
        ? {
            runs: req.body.runs !== undefined ? Number(req.body.runs) : undefined,
            extraType: req.body.extraType ?? undefined,
            extraRuns: req.body.extraRuns !== undefined ? Number(req.body.extraRuns) : undefined,
            isWicket: req.body.isWicket !== undefined ? Boolean(req.body.isWicket) : undefined,
            wicketType: req.body.wicketType ?? undefined,
            shotType: req.body.shotType ?? undefined,
          }
        : undefined;

    const count = req.body?.count ? Math.max(1, Math.min(60, Number(req.body.count))) : 1;
    if (count > 1) {
      const result = await simulator.simulateMultipleBalls(match.id, count, override);
      res.json({ ball: result.balls[result.balls.length - 1], balls: result.balls, scorecard: result.scorecard });
      return;
    }

    const result = await simulator.simulateNextBall(match.id, override);
    res.json({ ball: result.ball, balls: [result.ball], scorecard: result.scorecard });
  });

  return router;
}
