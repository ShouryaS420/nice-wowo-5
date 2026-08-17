const buckets = new Map();

export function createRateLimit({ windowMs = 60_000, max = 120, keyPrefix = "api" } = {}) {
  return function rateLimit(req, res, next) {
    const now = Date.now();
    const identity = req.ip || req.socket?.remoteAddress || "unknown";
    const key = `${keyPrefix}:${identity}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
    bucket.count += 1;
    buckets.set(key, bucket);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > max) {
      return res.status(429).json({ success: false, code: "RATE_LIMIT_EXCEEDED", message: "Too many requests. Please try again shortly.", requestId: req.requestId });
    }
    next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) if (bucket.resetAt <= now) buckets.delete(key);
}, 60_000).unref?.();
