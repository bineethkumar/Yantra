import "server-only";

/**
 * Sliding-window rate limiter. Protects sign-in, 2FA codes, public token pages
 * and every Server Action from brute force and abuse.
 *
 * Each company runs on its own deployment, so an in-memory window per server
 * instance is a reasonable first layer. Put Vercel Firewall / WAF rate rules
 * in front for the network layer (see SECURITY.md).
 */
const buckets = new Map<string, number[]>();

export interface Limit {
  /** Max requests in the window. */
  max: number;
  windowMs: number;
}

export const LIMITS = {
  signIn: { max: 5, windowMs: 15 * 60_000 },
  mfa: { max: 6, windowMs: 10 * 60_000 },
  action: { max: 120, windowMs: 60_000 },
  publicToken: { max: 30, windowMs: 60_000 },
} satisfies Record<string, Limit>;

export function rateLimit(key: string, limit: Limit): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const list = (buckets.get(key) ?? []).filter((t) => now - t < limit.windowMs);
  if (list.length >= limit.max) {
    const retry = Math.ceil((limit.windowMs - (now - list[0]!)) / 1000);
    buckets.set(key, list);
    return { ok: false, retryAfterSec: retry };
  }
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > 50_000) {
    // Bounded memory: drop the oldest keys.
    for (const k of Array.from(buckets.keys()).slice(0, 10_000)) buckets.delete(k);
  }
  return { ok: true, retryAfterSec: 0 };
}
