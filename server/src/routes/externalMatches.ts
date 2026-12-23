import { Router } from 'express';
import { createAuthMiddleware } from '../auth/authService.js';
import { EventBus } from '../bus/eventBus.js';
import { Store } from '../db/store.js';
import { CricApiService } from '../external/cricApiService.js';

export function createExternalMatchesRouter(
  cricApi: CricApiService,
  store: Store,
  bus: EventBus,
  jwtSecret: string
): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(store, jwtSecret);

  router.get('/matches', async (req, res) => {
    const refresh = req.query.refresh === 'true';
    const result = await cricApi.getMatches(refresh);
    res.json(result);
  });

  router.get('/matches/:externalId/scorecard', async (req, res) => {
    const externalId = String(req.params.externalId || '');
    const result = await cricApi.getMatchScorecard(externalId);
    if (!result.data) {
      res.status(404).json({ error: result.error || 'Scorecard unavailable' });
      return;
    }
    res.json({ scorecard: result.data });
  });

  router.post('/matches/:externalId/import', requireAuth, requireAdmin, async (req, res) => {
    const externalId = String(req.params.externalId || '');
    const match = await cricApi.importMatchIntoHub(externalId, store, bus);
    res.status(201).json({ match });
  });

  return router;
}
