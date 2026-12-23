import { LlmClient } from './llmClient.js';

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(maxRequests = 5, windowMs = 10_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs = Date.now()): { allowed: boolean; remaining: number; retryAfterMs: number } {
    const cutoff = nowMs - this.windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldest = active[0];
      const retryAfterMs = Math.max(100, oldest + this.windowMs - nowMs);
      this.buckets.set(key, active);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    active.push(nowMs);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterMs: 0,
    };
  }
}

export interface ModerationResult {
  allowed: boolean;
  category: 'clean' | 'profanity' | 'hate_speech' | 'harassment' | 'threat' | 'spam';
  reason: string;
}

const SEVERE_WORDS = [
  'fuck',
  'fucking',
  'fucker',
  'motherfucker',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dickhead',
  'slut',
  'whore',
  'chutiya',
  'madarchod',
  'bhenchod',
  'bhosdike',
  'harami',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'retarded',
];

const HARASSMENT_TARGETS = [
  /\b(you|u|ur|your|he|she|they)\s+(are|r|is)?\s*(trash|garbage|stupid|idiot|moron|loser|pathetic|scum|worthless|clown)\b/i,
  /\b(fuck|f[*@#_.]+ck|f[*@#_.]+k|bitch|b[*@#_.]+tch|asshole|cunt)\b/i,
  /\bshut\s+the\s+f+u*[*@#]*c*k*\s+up\b/i,
  /\bshut\s+up\s+(idiot|moron|loser|stupid)\b/i,
  /\bgo\s+die\b/i,
  /\bkill\s+(yourself|urself|himself|herself|them|you)\b/i,
  /\bkys\b/i,
  /\b(i\s+will|gonna|going\s+to)\s+(kill|hurt|stab|shoot|murder)\s+(you|u|him|her|them)\b/i,
];

const SPAM_PATTERNS = [
  /https?:\/\/\S*(free|bet|promo|crypto|airdrop|telegram|whatsapp|vip|hack)/i,
  /\b(dm\s+me\s+for\s+fixed|fixed\s+match|guaranteed\s+bet|click\s+link\s+in\s+bio)\b/i,
];

function normalizeForModeration(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function runDeterministicModeration(rawText: string): ModerationResult {
  const trimmed = rawText.trim();
  const normalized = normalizeForModeration(trimmed);
  const compactNoSpaces = normalized.replace(/\s+/g, '');

  // Check explicit threats & targeted harassment first (avoids false positives on "killer yorker" etc.)
  for (const rx of HARASSMENT_TARGETS) {
    if (rx.test(trimmed) || rx.test(normalized)) {
      return {
        allowed: false,
        category: 'harassment',
        reason: 'Message contains targeted harassment or threats of violence',
      };
    }
  }

  // Check severe profanity / slurs as whole words or obfuscated spaced letters
  const words = normalized.split(' ');
  for (const word of words) {
    if (SEVERE_WORDS.includes(word)) {
      return {
        allowed: false,
        category: 'profanity',
        reason: 'Message contains abusive profanity or slurs',
      };
    }
  }

  // Check spaced-out severe slurs (e.g. "f u c k")
  for (const slur of ['fuck', 'bitch', 'cunt', 'nigger', 'faggot', 'madarchod', 'bhenchod', 'chutiya']) {
    if (compactNoSpaces.includes(slur)) {
      return {
        allowed: false,
        category: 'profanity',
        reason: 'Message contains obfuscated abusive language',
      };
    }
  }

  for (const rx of SPAM_PATTERNS) {
    if (rx.test(trimmed)) {
      return {
        allowed: false,
        category: 'spam',
        reason: 'Promotional betting spam and suspicious links are not allowed',
      };
    }
  }

  return {
    allowed: true,
    category: 'clean',
    reason: 'Clean',
  };
}

export async function moderateChatMessage(rawText: string, llm: LlmClient): Promise<ModerationResult> {
  const deterministic = runDeterministicModeration(rawText);
  if (!deterministic.allowed) {
    return deterministic;
  }

  if (!llm.isConfigured) {
    return deterministic;
  }

  const completion = await llm.complete(
    [
      {
        role: 'system',
        content:
          'You moderate a live cricket fan chat. Allow enthusiastic cricket banter (e.g. "killer yorker", "smash him for six", "destroy the bowling", "dead ball", "what a shot"). Block harassment, hate speech, personal threats, severe profanity, doxxing, or betting spam. Respond ONLY with strict JSON: {"allowed": boolean, "category": "clean"|"profanity"|"hate_speech"|"harassment"|"threat"|"spam", "reason": "short reason"}.',
      },
      {
        role: 'user',
        content: `Chat message: ${JSON.stringify(rawText)}`,
      },
    ],
    { maxTokens: 90, temperature: 0, timeoutMs: 3000 }
  );

  if (!completion) return deterministic;

  try {
    const jsonMatch = completion.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return deterministic;
    const parsed = JSON.parse(jsonMatch[0]) as Partial<ModerationResult>;
    if (typeof parsed.allowed === 'boolean' && !parsed.allowed) {
      return {
        allowed: false,
        category: parsed.category || 'harassment',
        reason: parsed.reason || 'Flagged by AI moderation',
      };
    }
  } catch {
    return deterministic;
  }

  return deterministic;
}
