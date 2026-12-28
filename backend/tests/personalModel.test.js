import test from "node:test";
import assert from "node:assert/strict";

import {
  createCategory,
  deleteCategoryAndDetachTransactions,
  deleteTransaction,
  getSummary,
  listTransactions,
} from "../models/personalModel.js";

test("deleteCategoryAndDetachTransactions nulls tx refs then deletes category in a transaction", async () => {
  const calls = [];
  let txState = "none";
  const connection = {
    async beginTransaction() { calls.push(["begin"]); txState = "started"; },
    async execute(sql, params) {
      calls.push(["exec", sql.trim().replace(/\s+/g, " "), params]);
      if (sql.includes("SELECT id") && sql.includes("FOR UPDATE")) {
        return [[{ id: 5 }]];
      }
      if (sql.includes("UPDATE personal_transactions")) {
        assert.equal(txState, "started");
        return [{ affectedRows: 2 }];
      }
      if (sql.includes("DELETE FROM personal_categories")) {
        return [{ affectedRows: 1 }];
      }
      throw new Error("unexpected sql");
    },
    async commit() { calls.push(["commit"]); txState = "committed"; },
    async rollback() { calls.push(["rollback"]); txState = "rolledback"; },
    release() { calls.push(["release"]); },
  };
  const pool = { async getConnection() { calls.push(["getConnection"]); return connection; } };

  const result = await deleteCategoryAndDetachTransactions({ userId: 9, categoryId: 5 }, { pool });

  assert.deepEqual(result, { deleted: true });
  assert.deepEqual(calls[0], ["getConnection"]);
  assert.deepEqual(calls[1], ["begin"]);
  // select lock
  assert.equal(calls[2][0], "exec");
  assert.match(calls[2][1], /SELECT id FROM personal_categories/);
  assert.deepEqual(calls[2][2], [5, 9]);
  // null out tx
  assert.match(calls[3][1], /UPDATE personal_transactions SET category_id = NULL/);
  assert.deepEqual(calls[3][2], [9, 5]);
  // delete category scoped
  assert.match(calls[4][1], /DELETE FROM personal_categories WHERE id = \? AND user_id = \?/);
  assert.deepEqual(calls[4][2], [5, 9]);
  assert.deepEqual(calls[5], ["commit"]);
  assert.deepEqual(calls[6], ["release"]);
  assert.equal(txState, "committed");
});

test("deleteCategoryAndDetachTransactions returns deleted:false for missing/other-user category", async () => {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push("begin"); },
    async execute(sql) {
      if (sql.includes("FOR UPDATE")) return [[]];
      calls.push("unexpected");
      return [[]];
    },
    async commit() { calls.push("commit"); },
    async rollback() { calls.push("rollback"); },
    release() { calls.push("release"); },
  };
  const pool = { async getConnection() { return connection; } };

  const result = await deleteCategoryAndDetachTransactions({ userId: 1, categoryId: 2 }, { pool });

  assert.deepEqual(result, { deleted: false });
  assert.deepEqual(calls, ["begin", "rollback", "release"]);
});

test("deleteCategoryAndDetachTransactions rolls back on failure", async () => {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push("begin"); },
    async execute(sql) {
      if (sql.includes("FOR UPDATE")) return [[{ id: 5 }]];
      if (sql.includes("UPDATE personal_transactions")) return [{ affectedRows: 1 }];
      if (sql.includes("DELETE FROM personal_categories")) throw new Error("delete failed");
      return [[]];
    },
    async commit() { calls.push("commit"); },
    async rollback() { calls.push("rollback"); },
    release() { calls.push("release"); },
  };
  const pool = { async getConnection() { return connection; } };

  await assert.rejects(
    () => deleteCategoryAndDetachTransactions({ userId: 1, categoryId: 5 }, { pool }),
    /delete failed/
  );
  assert.deepEqual(calls, ["begin", "rollback", "release"]);
});

test("createCategory scopes insert to authenticated user and reads back scoped row", async () => {
  const calls = [];
  const db = {
    async execute(sql, params) {
      calls.push([sql.trim().replace(/\s+/g, " "), params]);
      if (sql.includes("INSERT INTO personal_categories")) {
        return [{ insertId: 77 }];
      }
      if (sql.includes("SELECT id, name, type")) {
        return [[{ id: 77, user_id: 3, name: "Food", type: "expense", created_at: "t", updated_at: "t" }]];
      }
      throw new Error("unexpected");
    },
  };

  const row = await createCategory({ userId: 3, name: "Food", type: "expense" }, { pool: db });
  assert.equal(row.id, 77);
  assert.deepEqual(calls[0][1], [3, "Food", "expense"]);
  assert.deepEqual(calls[1][1], [77, 3, "expense"]);
});

test("deleteTransaction deletes only the authenticated user's transaction", async () => {
  const calls = [];
  const db = {
    async execute(sql, params) {
      calls.push([sql.trim().replace(/\s+/g, " "), params]);
      return [{ affectedRows: 1 }];
    },
  };

  const result = await deleteTransaction({ userId: 12, transactionId: 34 }, { pool: db });

  assert.deepEqual(result, { deleted: true });
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /DELETE FROM personal_transactions WHERE id = \? AND user_id = \?/);
  assert.deepEqual(calls[0][1], [34, 12]);
});

test("deleteTransaction returns deleted:false when not owned or missing", async () => {
  const db = {
    async execute() {
      return [{ affectedRows: 0 }];
    },
  };

  const result = await deleteTransaction({ userId: 12, transactionId: 34 }, { pool: db });

  assert.deepEqual(result, { deleted: false });
});

test("listTransactions inlines validated limit/offset and keeps filters parameterized", async () => {
  const calls = [];
  const db = {
    async execute(sql, params) {
      calls.push([sql, params]);
      return [[{
        id: 1,
        type: "expense",
        category_id: 5,
        category_name: "Food",
        amount_paise: 2500,
        transaction_date: "2026-12-20",
        description: "Lunch",
        payment_method: "upi",
        note: null,
        created_at: "c",
        updated_at: "u",
      }]];
    },
  };

  const rows = await listTransactions({
    userId: 42,
    type: "expense",
    monthStart: "2026-12-01",
    monthEnd: "2027-01-01",
    categoryId: 5,
    limit: 10,
    offset: 20,
  }, { pool: db });

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /LIMIT 10 OFFSET 20/);
  assert.doesNotMatch(calls[0][0], /LIMIT \? OFFSET \?/);
  assert.deepEqual(calls[0][1], [42, "expense", "2026-12-01", "2027-01-01", 5]);
  assert.equal(rows[0].amountPaise, 2500);
});

test("listTransactions defaults invalid pagination values safely", async () => {
  const calls = [];
  const db = { async execute(sql, params) { calls.push([sql, params]); return [[]]; } };

  await listTransactions({ userId: 7, limit: "abc", offset: -1 }, { pool: db });
  await listTransactions({ userId: 7, limit: 101, offset: 1.5 }, { pool: db });
  await listTransactions({ userId: 7 }, { pool: db });

  assert.match(calls[0][0], /LIMIT 20 OFFSET 0/);
  assert.deepEqual(calls[0][1], [7]);
  assert.match(calls[1][0], /LIMIT 20 OFFSET 0/);
  assert.match(calls[2][0], /LIMIT 20 OFFSET 0/);
});

test("getSummary inlines validated recentLimit and keeps month params parameterized", async () => {
  const calls = [];
  const db = {
    async execute(sql, params) {
      calls.push([sql, params]);
      if (sql.includes("SUM(CASE WHEN type = 'income'")) {
        return [[{ total_income_paise: 5000, total_expense_paise: 1200, transaction_count: 2 }]];
      }
      return [[{
        id: 9,
        type: "expense",
        category_id: null,
        category_name: null,
        amount_paise: 1200,
        transaction_date: "2026-12-20",
        description: "Tea",
        payment_method: "cash",
        note: null,
        created_at: "c",
        updated_at: "u",
      }]];
    },
  };

  const summary = await getSummary({
    userId: 3,
    monthStart: "2026-12-01",
    monthEnd: "2027-01-01",
    recentLimit: 5,
  }, { pool: db });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0][1], [3, "2026-12-01", "2027-01-01"]);
  assert.match(calls[1][0], /LIMIT 5\s*$/);
  assert.doesNotMatch(calls[1][0], /LIMIT \?/);
  assert.deepEqual(calls[1][1], [3, "2026-12-01", "2027-01-01"]);
  assert.equal(summary.transactionCount, 2);
  assert.equal(summary.recentTransactions[0].id, 9);
});

test("getSummary defaults invalid recentLimit safely", async () => {
  const calls = [];
  const db = {
    async execute(sql, params) {
      calls.push([sql, params]);
      if (sql.includes("SUM(CASE WHEN type = 'income'")) return [[{ total_income_paise: 0, total_expense_paise: 0, transaction_count: 0 }]];
      return [[]];
    },
  };

  await getSummary({ userId: 1, monthStart: "2026-12-01", monthEnd: "2027-01-01", recentLimit: 0 }, { pool: db });
  await getSummary({ userId: 1, monthStart: "2026-12-01", monthEnd: "2027-01-01", recentLimit: "5" }, { pool: db });
  await getSummary({ userId: 1, monthStart: "2026-12-01", monthEnd: "2027-01-01", recentLimit: 999 }, { pool: db });

  assert.match(calls[1][0], /LIMIT 5\s*$/);
  assert.match(calls[3][0], /LIMIT 5\s*$/);
  assert.match(calls[5][0], /LIMIT 5\s*$/);
  assert.deepEqual(calls[1][1], [1, "2026-12-01", "2027-01-01"]);
});
