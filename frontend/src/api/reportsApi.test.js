import test from "node:test";
import assert from "node:assert/strict";

import {
  getGroupExpenseReport,
  getGroupMemberExpenseReport,
  getPersonalFinanceReport,
} from "./reportsApi.js";
import { API_BASE_URL } from "./config.js";

const originalFetch = globalThis.fetch;

const setup = () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({ message: "ok" }),
    };
  };
  return calls;
};

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("getPersonalFinanceReport sends the selected month query", async () => {
  const calls = setup();

  await getPersonalFinanceReport({ month: "2026-12" }, "test-token");

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${API_BASE_URL}/reports/personal/finance?month=2026-12`
  );
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-token");
});

test("getPersonalFinanceReport remains compatible with a month string", async () => {
  const calls = setup();

  await getPersonalFinanceReport("2026-11", "test-token");

  assert.equal(
    calls[0].url,
    `${API_BASE_URL}/reports/personal/finance?month=2026-11`
  );
});

test("getGroupMemberExpenseReport uses the backend member-breakdown route", async () => {
  const calls = setup();

  await getGroupMemberExpenseReport(3, 7, "test-token");

  assert.equal(
    calls[0].url,
    `${API_BASE_URL}/reports/groups/3/member-breakdown/7`
  );
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-token");
});

test("getGroupExpenseReport uses the group expenses report route", async () => {
  const calls = setup();

  await getGroupExpenseReport(3, "test-token");

  assert.equal(calls[0].url, `${API_BASE_URL}/reports/groups/3/expenses`);
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-token");
});

test("getPersonalFinanceReport rejects invalid filter types", async () => {
  setup();
  await assert.rejects(
    () => getPersonalFinanceReport([], "test-token"),
    /Filters must be an object/
  );
});
