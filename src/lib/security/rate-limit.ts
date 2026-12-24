import { AppError } from "@/lib/errors";

interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();

// Periodically prune stale buckets to prevent unbounded memory growth
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;
let lastPrunedAt = Date.now();

function pruneOldBuckets(now: number, maxWindowMs: number) {
  if (now - lastPrunedAt < PRUNE_INTERVAL_MS) return;
  lastPrunedAt = now;
  const cutoff = now - maxWindowMs;
  for (const [key, bucket] of buckets.entries()) {
    const active = bucket.timestamps.filter((t) => t > cutoff);
    if (active.length === 0) buckets.delete(key);
    else bucket.timestamps = active;
  }
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

/**
 * Sliding-window per-instance rate limiter (zero external latency, generous enough
 * for automated eval suites while protecting free-tier LLM & auth endpoints from abuse).
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  pruneOldBuckets(now, Math.max(windowMs, 60_000));

  const cutoff = now - windowMs;
  const existing = buckets.get(key);
  const timestamps = existing
    ? existing.timestamps.filter((t) => t > cutoff)
    : [];

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? now;
    const resetSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, { timestamps });
    return { allowed: false, limit, remaining: 0, resetSeconds };
  }

  timestamps.push(now);
  buckets.set(key, { timestamps });
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - timestamps.length),
    resetSeconds: Math.ceil(windowMs / 1000),
  };
}

export function assertRateLimit(
  req: Request,
  bucketName: string,
  limit: number,
  windowMs: number,
  extraScope?: string,
): void {
  const scope = extraScope ?? getClientIp(req);
  const res = checkRateLimit(`${bucketName}:${scope}`, limit, windowMs);
  if (!res.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      `Too many requests on ${bucketName}. Please retry in ${res.resetSeconds}s.`,
      429,
      { limit: res.limit, retry_after_seconds: res.resetSeconds },
    );
  }
}

export function resetRateLimitsForTest(): void {
  buckets.clear();
}
