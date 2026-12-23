import crypto from 'node:crypto';
import { Router } from 'express';
import { LlmClient } from '../ai/llmClient.js';
import { moderateChatMessage, SlidingWindowRateLimiter } from '../ai/moderation.js';
import { AuthenticatedRequest, createAuthMiddleware } from '../auth/authService.js';
import { EventBus } from '../bus/eventBus.js';
import { Store } from '../db/store.js';

export function createChatRouter(
  store: Store,
  bus: EventBus,
  llm: LlmClient,
  jwtSecret: string,
  rateLimiter: SlidingWindowRateLimiter
): Router {
  const router = Router({ mergeParams: true });
  const { requireAuth } = createAuthMiddleware(store, jwtSecret);

  router.get('/', async (req, res) => {
    const matchId = String((req.params as Record<string, string>).id || '');
    const match = await store.getMatchById(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const messages = await store.getRecentChatMessages(match.id, limit);
    res.json({ messages });
  });

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const matchId = String((req.params as Record<string, string>).id || '');
    const match = await store.getMatchById(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Message text cannot be empty' });
      return;
    }
    if (rawText.length > 500) {
      res.status(400).json({ error: 'Message text cannot exceed 500 characters' });
      return;
    }

    // M5 Rate Limit: 5 messages per 10 seconds per user
    const rateCheck = rateLimiter.check(`${req.user!.id}:${match.id}`);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(Math.ceil(rateCheck.retryAfterMs / 1000)));
      res.status(429).json({
        error: 'Rate limit exceeded: maximum 5 messages per 10 seconds',
        retryAfterMs: rateCheck.retryAfterMs,
      });
      return;
    }

    // M5 AI Moderation: Block abuse with HTTP 422
    const mod = await moderateChatMessage(rawText, llm);
    if (!mod.allowed) {
      res.status(422).json({
        error: `Message blocked by moderation: ${mod.reason}`,
        category: mod.category,
        flagged: true,
      });
      return;
    }

    const message = await store.insertChatMessage({
      id: crypto.randomUUID(),
      matchId: match.id,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      text: rawText,
      createdAt: new Date().toISOString(),
    });

    await bus.publish(match.id, {
      type: 'chat',
      matchId: match.id,
      message,
    });

    res.status(201).json({
      message,
      rateLimitRemaining: rateCheck.remaining,
    });
  });

  return router;
}
