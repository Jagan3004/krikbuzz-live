import { Router } from 'express';
import { createAuthMiddleware } from '../auth/authService.js';
import { EventBus } from '../bus/eventBus.js';
import { Store } from '../db/store.js';
import { CricApiService } from '../external/cricApiService.js';
import { DataSportsService } from '../external/dataSportsService.js';

export function createExternalMatchesRouter(
  cricApi: CricApiService,
  dataSports: DataSportsService,
  store: Store,
  bus: EventBus,
  jwtSecret: string
): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(store, jwtSecret);

  router.get('/matches', async (req, res) => {
    const refresh = req.query.refresh === 'true';
    const [dsRes, caRes] = await Promise.all([
      dataSports.getMatches(refresh),
      cricApi.getMatches(refresh),
    ]);

    const combined = [
      ...dsRes.matches,
      ...caRes.matches.map((m) => ({ ...m, provider: 'CricAPI' as const })),
    ];

    const priority = { live: 0, fixture: 1, result: 2, unknown: 3 };
    combined.sort((a, b) => priority[a.ms] - priority[b.ms] || a.dateTimeGMT.localeCompare(b.dateTimeGMT));

    res.json({
      enabled: dsRes.enabled || caRes.enabled,
      providers: {
        dataSports: dsRes.enabled,
        cricApi: caRes.enabled,
      },
      cachedAt: caRes.cachedAt || new Date().toISOString(),
      quota: caRes.quota,
      matches: combined,
      error: dsRes.error || caRes.error,
    });
  });

  router.get('/matches/:externalId/scorecard', async (req, res) => {
    const externalId = String(req.params.externalId || '');
    if (externalId.startsWith('ds:')) {
      const result = await dataSports.getScorecard(externalId);
      if (!result.data) {
        res.status(404).json({ error: result.error || 'Scorecard unavailable' });
        return;
      }
      res.json({ scorecard: result.data });
      return;
    }

    const result = await cricApi.getMatchScorecard(externalId);
    if (!result.data) {
      res.status(404).json({ error: result.error || 'Scorecard unavailable' });
      return;
    }
    res.json({ scorecard: result.data });
  });

  router.post('/matches/:externalId/import', requireAuth, requireAdmin, async (req, res) => {
    const externalId = String(req.params.externalId || '');
    const match = externalId.startsWith('ds:')
      ? await dataSports.importMatchIntoHub(externalId, store, bus)
      : await cricApi.importMatchIntoHub(externalId, store, bus);
    res.status(201).json({ match });
  });

  return router;
}
