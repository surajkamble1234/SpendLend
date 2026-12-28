import test from "node:test";
import assert from "node:assert/strict";

import { userLogin, userRegister } from "../controllers/userContoller.js";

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

test("register rejects passwords longer than bcrypt's 72-byte limit", async () => {
  const res = makeRes();
  let nextCalled = false;

  await userRegister(
    {
      body: {
        name: "Alice",
        email: "alice@example.com",
        password: "a".repeat(73),
      },
    },
    res,
    () => {
      nextCalled = true;
    }
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Password must be at most 72 bytes long");
  assert.equal(nextCalled, false);
});

test("register enforces the byte limit for multibyte passwords", async () => {
  const res = makeRes();
  const password = "€".repeat(25);

  assert.ok(password.length < 72);
  assert.ok(Buffer.byteLength(password, "utf8") > 72);

  await userRegister(
    {
      body: {
        name: "Alice",
        email: "alice@example.com",
        password,
      },
    },
    res,
    () => {}
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Password must be at most 72 bytes long");
});

test("login still validates missing credentials without touching the database", async () => {
  const res = makeRes();
  let nextCalled = false;

  await userLogin(
    { body: { email: "", password: "" } },
    res,
    () => {
      nextCalled = true;
    }
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Email and password are required");
  assert.equal(nextCalled, false);
});
