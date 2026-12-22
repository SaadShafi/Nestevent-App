import assert from 'node:assert/strict';

import { ApiError } from '@/api/errors';
import { authApi } from '@/api/services/auth';
import { currentTokens, saveTokens, type Tokens } from '@/api/session';

/** Seeded accounts (backend `npm run seed`). */
export const PASSWORD = 'Str0ngPassw0rd!';
export const HOST = 'host@nest.local';
export const GUEST = 'guest@nest.local';
export const SEED_EVENT_SLUG = 'midnight-garden';

// Login is rate limited, so each account signs in once per test file and later switches reuse its session.
const sessions = new Map<string, Tokens>();
let active: string | null = null;

/** Switch to `email`'s session (signing in on first use); every following call uses it. */
export async function signIn(email: string, password = PASSWORD) {
  if (active && currentTokens()) sessions.set(active, currentTokens()!); // keep rotated tokens
  const known = sessions.get(email);
  if (known) {
    await saveTokens(known);
  } else {
    await saveTokens(null);
    await withRateLimitRetry(() => authApi.login(email, password));
    sessions.set(email, currentTokens()!);
  }
  active = email;
}

/** Login allows 10 requests a minute per IP: wait out a RATE_LIMITED reply instead of failing the run. */
export async function withRateLimitRetry<T>(fn: () => Promise<T>, attempts = 8): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'RATE_LIMITED' || i >= attempts) throw e;
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
}

export const unique = (prefix = 'qa') => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Random US test number in the 555-01xx range (valid E.164, never a real subscriber). */
export const testPhone = () => `+1415555${String(Math.floor(Math.random() * 100)).padStart(2, '0')}${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`;

/** Assert that a call fails with an `ApiError` carrying `code` (and, optionally, the HTTP status). */
export async function rejectsWith(p: Promise<unknown>, code: string, status?: number) {
  await assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof ApiError, `expected ApiError, got ${String(e)}`);
    assert.equal(e.code, code, `expected ${code}, got ${e.code}: ${e.message}`);
    if (status != null) assert.equal(e.status, status);
    return true;
  });
}
