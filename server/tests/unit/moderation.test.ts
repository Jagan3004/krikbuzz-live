import { describe, expect, it } from 'vitest';
import { runDeterministicModeration, SlidingWindowRateLimiter } from '../../src/ai/moderation.js';

describe('Moderation & Rate Limiter', () => {
  it('blocks abuse, slurs, harassment, and spam while allowing cricket banter', () => {
    expect(runDeterministicModeration('What a killer yorker by Bumrah!').allowed).toBe(true);
    expect(runDeterministicModeration('Smash him for six! Destroy the bowling!').allowed).toBe(true);
    expect(runDeterministicModeration('Dead ball? Close call!').allowed).toBe(true);

    expect(runDeterministicModeration('You are stupid and worthless').allowed).toBe(false);
    expect(runDeterministicModeration('f*ck you moron').allowed).toBe(false);
    expect(runDeterministicModeration('kys loser').allowed).toBe(false);
    expect(runDeterministicModeration('http://scam.com/free-bet-promo').allowed).toBe(false);
  });

  it('enforces sliding window 5 messages per 10 seconds', () => {
    const limiter = new SlidingWindowRateLimiter(5, 10_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.check('user-1', t0 + i * 100).allowed).toBe(true);
    }
    const sixth = limiter.check('user-1', t0 + 1000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBeGreaterThan(0);

    // After 10 seconds window expires, user can send again
    expect(limiter.check('user-1', t0 + 10_050).allowed).toBe(true);
  });
});
