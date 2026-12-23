import crypto from 'node:crypto';
import { Router } from 'express';
import {
  AuthenticatedRequest,
  createAuthMiddleware,
  hashPassword,
  signAuthToken,
  verifyPassword,
} from '../auth/authService.js';
import { ConflictError, Store } from '../db/store.js';

export function createAuthRouter(store: Store, jwtSecret: string): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(store, jwtSecret);

  router.post('/signup', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

    if (!emailRaw || !emailRaw.includes('@')) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters' });
      return;
    }

    try {
      // Role is ALWAYS 'fan' on public signup (prevent client-side privilege escalation)
      const user = await store.createUser({
        id: crypto.randomUUID(),
        email: emailRaw,
        name: name.slice(0, 60),
        passwordHash: hashPassword(password),
        role: 'fan',
      });
      const token = signAuthToken(user, jwtSecret);
      res.status(201).json({ token, user });
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to create account' });
    }
  });

  router.post('/login', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!emailRaw || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const record = await store.findUserByEmail(emailRaw);
    if (!record || !verifyPassword(password, record.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const user = {
      id: record.id,
      email: record.email,
      name: record.name,
      role: record.role,
      createdAt: record.createdAt,
    };
    const token = signAuthToken(user, jwtSecret);
    res.json({ token, user });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  return router;
}
