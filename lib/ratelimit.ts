// Best-effort in-memory fixed-window rate limiter.
//
// On serverless (Vercel Fluid) this state lives per instance and is NOT shared across instances, so
// it blunts bursts and casual abuse but is not a hard, global guarantee. For durable, distributed
// limits put the Vercel WAF (rate-limit rules) in front, or back this with a shared store (e.g.
// Upstash Redis). See SECURITY.md. It is intentionally dependency-free so it can run in middleware.

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

function sweep(now: number) {
  for (const [key, b] of buckets) {
    if (now >= b.resetAt) buckets.delete(key);
  }
}

export interface RateLimitResult {
  /** Whether this request is allowed. */
  ok: boolean;
  /** Seconds until the window resets (for a `Retry-After` header) when `ok` is false. */
  retryAfter: number;
}

/**
 * Count one hit against `key` within a fixed `windowMs` window.
 * Returns `{ ok: false }` once more than `limit` hits land in the same window.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) sweep(now);

  const b = buckets.get(key);
  if (!b || now >= b.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { ok: false, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
  return { ok: true, retryAfter: 0 };
}

/** Test-only: drop all counters. */
export function __resetRateLimit() {
  buckets.clear();
}
