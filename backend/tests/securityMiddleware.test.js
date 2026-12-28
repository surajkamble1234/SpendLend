import test from "node:test";
import assert from "node:assert/strict";

import { createSecurityHeaders } from "../middlewares/securityHeadersMiddleware.js";
import { createRateLimiter } from "../middlewares/rateLimitMiddleware.js";
import { parseTrustProxyHops } from "../config/proxy.js";

const makeRes = () => ({
  headers: {},
  statusCode: null,
  body: null,
  setHeader(name, value) {
    this.headers[name.toLowerCase()] = value;
  },
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

test("security headers include strict API CSP and baseline protections", () => {
  const res = makeRes();
  let nextCalled = false;
  createSecurityHeaders()({ headers: {} }, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.equal(res.headers["x-frame-options"], "DENY");
  assert.equal(res.headers["referrer-policy"], "no-referrer");
  assert.equal(res.headers["permissions-policy"], "camera=(), microphone=(), geolocation=()");
  assert.equal(
    res.headers["content-security-policy"],
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  );
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.headers["strict-transport-security"], undefined);
});

test("security headers add HSTS only in production", () => {
  const res = makeRes();
  createSecurityHeaders({ isProduction: true })({}, res, () => {});
  assert.equal(res.headers["strict-transport-security"], "max-age=31536000");
});

test("parseTrustProxyHops accepts only bounded numeric hop counts", () => {
  assert.equal(parseTrustProxyHops(undefined), 0);
  assert.equal(parseTrustProxyHops(""), 0);
  assert.equal(parseTrustProxyHops("0"), 0);
  assert.equal(parseTrustProxyHops("false"), 0);
  assert.equal(parseTrustProxyHops("1"), 1);
  assert.equal(parseTrustProxyHops(" 2 "), 2);
  assert.equal(parseTrustProxyHops("10"), 10);
  assert.equal(parseTrustProxyHops("true"), null);
  assert.equal(parseTrustProxyHops("11"), null);
  assert.equal(parseTrustProxyHops("-1"), null);
  assert.equal(parseTrustProxyHops("1.5"), null);
  assert.equal(parseTrustProxyHops("1,2"), null);
});

test("rate limiter allows requests up to the limit and then returns 429", () => {
  let currentTime = 1_000_000;
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 2,
    now: () => currentTime,
    keyGenerator: (req) => req.ip,
  });

  let nextCalls = 0;
  const next = () => {
    nextCalls += 1;
  };

  const first = makeRes();
  limiter({ ip: "203.0.113.1" }, first, next);
  const second = makeRes();
  limiter({ ip: "203.0.113.1" }, second, next);
  const third = makeRes();
  limiter({ ip: "203.0.113.1" }, third, next);

  assert.equal(nextCalls, 2);
  assert.equal(first.headers["ratelimit-limit"], "2");
  assert.equal(first.headers["ratelimit-remaining"], "1");
  assert.equal(second.headers["ratelimit-remaining"], "0");
  assert.equal(third.statusCode, 429);
  assert.equal(third.body.message, "Too many requests. Please try again later.");
  assert.equal(third.headers["retry-after"], "60");
  assert.equal(first.headers["retry-after"], undefined);
});

test("rate limiter tracks different keys separately and resets after the window", () => {
  let currentTime = 5_000;
  const limiter = createRateLimiter({
    windowMs: 10_000,
    max: 1,
    now: () => currentTime,
    keyGenerator: (req) => req.ip,
  });

  let allowed = 0;
  const next = () => {
    allowed += 1;
  };

  limiter({ ip: "198.51.100.1" }, makeRes(), next);
  limiter({ ip: "198.51.100.2" }, makeRes(), next);
  const blocked = makeRes();
  limiter({ ip: "198.51.100.1" }, blocked, next);
  assert.equal(blocked.statusCode, 429);

  currentTime += 10_000;
  limiter({ ip: "198.51.100.1" }, makeRes(), next);
  assert.equal(allowed, 3);
});

test("rate limiter uses socket address fallback and bounds tracked keys", () => {
  let currentTime = 0;
  const limiter = createRateLimiter({
    windowMs: 1000,
    max: 1,
    maxEntries: 2,
    now: () => currentTime,
  });

  let allowed = 0;
  const next = () => {
    allowed += 1;
  };

  limiter({ socket: { remoteAddress: "192.0.2.1" } }, makeRes(), next);
  limiter({ socket: { remoteAddress: "192.0.2.2" } }, makeRes(), next);
  limiter({ socket: { remoteAddress: "192.0.2.3" } }, makeRes(), next);

  assert.equal(allowed, 3);
});

test("rate limiter rejects invalid configuration", () => {
  assert.throws(() => createRateLimiter({ windowMs: 0 }), /windowMs/);
  assert.throws(() => createRateLimiter({ max: 0 }), /max/);
  assert.throws(() => createRateLimiter({ maxEntries: 0 }), /maxEntries/);
});
