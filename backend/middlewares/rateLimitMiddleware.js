const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_REQUESTS = 300;

const defaultKeyGenerator = (req) =>
  req.ip || (req.socket && req.socket.remoteAddress) || "unknown";

export function createRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  max = DEFAULT_MAX_REQUESTS,
  now = () => Date.now(),
  keyGenerator = defaultKeyGenerator,
  maxEntries = 10000,
  message = "Too many requests. Please try again later.",
} = {}) {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new TypeError("windowMs must be a positive number");
  }
  if (!Number.isSafeInteger(max) || max <= 0) {
    throw new TypeError("max must be a positive integer");
  }
  if (!Number.isSafeInteger(maxEntries) || maxEntries <= 0) {
    throw new TypeError("maxEntries must be a positive integer");
  }

  const requests = new Map();

  const pruneForCapacity = (currentTime) => {
    for (const [key, entry] of requests) {
      if (entry.resetAt <= currentTime) {
        requests.delete(key);
      }
    }

    while (requests.size >= maxEntries) {
      const oldestKey = requests.keys().next().value;
      requests.delete(oldestKey);
    }
  };

  return function rateLimiter(req, res, next) {
    const currentTime = now();
    const key = String(keyGenerator(req));
    let entry = requests.get(key);

    if (!entry || entry.resetAt <= currentTime) {
      if (requests.size >= maxEntries) {
        pruneForCapacity(currentTime);
      }
      entry = { count: 0, resetAt: currentTime + windowMs };
      requests.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000));

    if (typeof res.setHeader === "function") {
      res.setHeader("RateLimit-Limit", String(max));
      res.setHeader("RateLimit-Remaining", String(remaining));
      res.setHeader("RateLimit-Reset", String(retryAfter));
    }

    if (entry.count > max) {
      if (typeof res.setHeader === "function") {
        res.setHeader("Retry-After", String(retryAfter));
      }
      return res.status(429).json({ message });
    }

    return next();
  };
}

export const apiRateLimiter = createRateLimiter({ max: 300 });
export const authRateLimiter = createRateLimiter({
  max: 20,
  message: "Too many authentication attempts. Please try again later.",
});
export const importRateLimiter = createRateLimiter({
  max: 30,
  message: "Too many import requests. Please try again later.",
});
