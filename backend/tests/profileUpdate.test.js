import test from "node:test";
import assert from "node:assert/strict";

import { authMiddleware } from "../middlewares/authMiddleware.js";
import { updateProfile } from "../controllers/userContoller.js";

const makeRes = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; },
});

const authed = async (body, deps) => {
  const req = { headers: { authorization: "Bearer t" }, body, user: undefined };
  const res = makeRes();
  let nextErr = null;
  await authMiddleware(req, res, async () => {
    await updateProfile(req, res, (e) => { nextErr = e; }, deps);
  }, { secret: "s", verify: () => ({ id: 7, email: "old@example.com" }) });
  return { req, res, nextErr };
};

test("updateProfile rejects missing token", async () => {
  const req = { headers: {}, body: { name: "A", email: "a@b.com" } };
  const res = makeRes();
  let called = false;
  await authMiddleware(req, res, () => { called = true; }, { secret: "s", verify: () => ({ id: 1 }) });
  assert.equal(called, false);
  assert.equal(res.statusCode, 401);
});

test("updateProfile validates input", async () => {
  const { res } = await authed({ name: "", email: "x@y.com" }, {});
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Name and email are required");
});

test("updateProfile rejects invalid email", async () => {
  const { res } = await authed({ name: "Alice", email: "bad" }, {});
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "A valid email is required");
});

test("updateProfile rejects duplicate email owned by another user", async () => {
  const { res } = await authed({ name: "Alice", email: "taken@example.com" }, {
    getUserdata: async () => ({ id: 99, email: "taken@example.com" }),
  });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "Email is already registered");
});

test("updateProfile updates own profile and returns safe user", async () => {
  const calls = [];
  const { res, req } = await authed({ name: "  Alice  ", email: " Alice@Example.com " }, {
    getUserdata: async (email) => { calls.push(["getUserdata", email]); return { id: 7, email: "old@example.com" }; },
    updateUserProfile: async (id, name, email) => { calls.push(["update", id, name, email]); return { affectedRows: 1 }; },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.user, { id: 7, name: "Alice", email: "alice@example.com" });
  assert.deepEqual(calls[1], ["update", 7, "Alice", "alice@example.com"]);
  assert.equal(req.user.id, 7); // no cross-user id accepted
});
