import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import { authMiddleware } from "../middlewares/authMiddleware.js";

const makeRes = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const runAuth = (headers, deps = { secret: "test-secret" }) => {
  const req = { headers };
  const res = makeRes();
  let nextCalled = false;
  authMiddleware(
    req,
    res,
    () => {
      nextCalled = true;
    },
    deps
  );
  return { req, res, nextCalled };
};

test("authMiddleware rejects missing Authorization header", () => {
  const { res, nextCalled } = runAuth({});
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Authorization token is required");
});

test("authMiddleware rejects invalid token", () => {
  const { res, nextCalled } = runAuth({ authorization: "Bearer not-a-jwt" });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Invalid or expired token");
});

test("authMiddleware accepts HS256 token and attaches safe user fields", () => {
  const token = jwt.sign(
    { id: 12, email: "user@example.com", extra: "ignored" },
    "test-secret",
    { algorithm: "HS256", expiresIn: "5m" }
  );
  const { req, nextCalled, res } = runAuth({ authorization: `Bearer ${token}` });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, null);
  assert.deepEqual(req.user, { id: 12, email: "user@example.com" });
});

test("authMiddleware rejects tokens signed with a non-HS256 algorithm", () => {
  const token = jwt.sign({ id: 12, email: "user@example.com" }, "test-secret", {
    algorithm: "HS384",
    expiresIn: "5m",
  });
  const { res, nextCalled } = runAuth({ authorization: `Bearer ${token}` });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Invalid or expired token");
});

test("authMiddleware rejects expired token", () => {
  const token = jwt.sign({ id: 12, email: "user@example.com" }, "test-secret", {
    algorithm: "HS256",
    expiresIn: -1,
  });
  const { res, nextCalled } = runAuth({ authorization: `Bearer ${token}` });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});
