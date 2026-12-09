import "server-only";
import { ApiError } from "./errors";

/**
 * Fixed-window in-memory limiter. Correct for a single instance (dev, demo, one container).
 * For multiple instances, swap the store for Redis behind the same interface (docs/SCALING.md).
 */
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    lastSweep = now;
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    throw new ApiError("RATE_LIMITED", `Too many requests. Try again in ${retryAfter}s.`, { retryAfter });
  }
}

/** Test helper. */
export function resetRateLimits() {
  buckets.clear();
}
