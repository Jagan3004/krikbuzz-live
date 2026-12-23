import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Store } from '../db/store.js';
import { UserPublic, UserRole } from '../types.js';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: UserPublic;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function signAuthToken(user: UserPublic, jwtSecret: string): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, jwtSecret, { expiresIn: '7d' });
}

export function verifyAuthToken(token: string, jwtSecret: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, jwtSecret) as AuthTokenPayload;
    if (!decoded || !decoded.sub || !decoded.role) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function createAuthMiddleware(store: Store, jwtSecret: string) {
  const requireAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required (missing Bearer token)' });
      return;
    }
    const payload = verifyAuthToken(token, jwtSecret);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired authentication token' });
      return;
    }
    // Verify user & authoritative role from server store
    const user = await store.findUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'User account no longer exists' });
      return;
    }
    req.user = user;
    next();
  };

  const optionalAuth = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (token) {
      const payload = verifyAuthToken(token, jwtSecret);
      if (payload) {
        const user = await store.findUserById(payload.sub);
        if (user) req.user = user;
      }
    }
    next();
  };

  const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin role required for this operation' });
      return;
    }
    next();
  };

  return { requireAuth, optionalAuth, requireAdmin };
}
