import test from "node:test";
import assert from "node:assert/strict";

import {
  getAllGroupsExpenseSummary,
  getCategorySpendingSummary,
  getGroupExpenseReport,
  getGroupMemberExpenseBreakdown,
  getMonthlySummaryReport,
  getPersonalFinanceReport,
} from "../controllers/reportsController.js";

const makeResponse = () => ({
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

const makePool = (handler) => {
  const calls = [];
  const connection = {
    async execute(sql, params) {
      calls.push({ sql, params });
      return handler(sql, params);
    },
    release() {},
  };

  return {
    pool: {
      async getConnection() {
        return connection;
      },
    },
    calls,
  };
};

const runController = async (controller, req) => {
  const res = makeResponse();
  let nextError = null;

  await controller(req, res, (err) => {
    nextError = err;
  });

  if (nextError) {
    throw nextError;
  }

  return res;
};

test("getGroupExpenseReport formats decimal rupees and includes payer and creator SQL fields", async () => {
  const { pool, calls } = makePool((sql) => {
    if (sql.includes("FROM spend_groups")) {
      return [[{ id: 9, name: "Trip", description: "Beach" }]];
    }
    if (sql.includes("FROM expenses AS e")) {
      return [[
        {
          id: 1,
          title: "Lunch",
          description: "Team meal",
          amount: "100.00",
          category: "Food",
          expense_date: "2026-12-01",
          split_method: "equal",
          paid_by_user_id: 5,
          created_by_user_id: 7,
          user_id: 5,
          user_name: "Asha",
          share_amount: "50.00",
        },
        {
          id: 1,
          title: "Lunch",
          description: "Team meal",
          amount: "100.00",
          category: "Food",
          expense_date: "2026-12-01",
          split_method: "equal",
          paid_by_user_id: 5,
          created_by_user_id: 7,
          user_id: 6,
          user_name: "Ben",
          share_amount: "50.00",
        },
      ]];
    }
    if (sql.includes("FROM group_members")) {
      return [[{ user_id: 5, member_name: "Asha", role: "admin" }]];
    }
    return [[]];
  });

  const res = await runController(getGroupExpenseReport, {
    params: { id: "9" },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.total_expenses, "100.00");
  assert.equal(res.body.expenses.length, 1);
  assert.equal(res.body.expenses[0].amount, "100.00");
  assert.equal(res.body.expenses[0].total_amount, "100.00");
  assert.equal(res.body.expenses[0].split_count, 2);
  assert.equal(res.body.expenses[0].splits[0].share_amount, "50.00");
  assert.equal(res.body.expenses[0].splits[1].share_amount, "50.00");
  assert.equal(res.body.expenses[0].paid_by, "User 5");
  assert.equal(res.body.expenses[0].created_by, "User 7");
  assert.equal(res.body.member_breakdown[0].member_name, "Asha");
  assert.equal(JSON.stringify(res.body).includes("₹"), false);

  const expenseCall = calls.find((call) => call.sql.includes("e.category"));
  assert.ok(expenseCall.sql.includes("e.paid_by_user_id"));
  assert.ok(expenseCall.sql.includes("e.created_by_user_id"));
});

test("getGroupExpenseReport returns zero decimal totals for an empty group", async () => {
  const { pool } = makePool((sql) => {
    if (sql.includes("FROM spend_groups")) {
      return [[{ id: 9, name: "Empty", description: "" }]];
    }
    return [[]];
  });

  const res = await runController(getGroupExpenseReport, {
    params: { id: "9" },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.total_expenses, "0.00");
  assert.deepEqual(res.body.expenses, []);
  assert.deepEqual(res.body.member_breakdown, []);
  assert.equal(JSON.stringify(res.body).includes("₹"), false);
});

test("getGroupMemberExpenseBreakdown reads payer and creator ids from SQL", async () => {
  const { pool, calls } = makePool((sql) => {
    if (sql.includes("FROM group_members")) {
      return [[{ id: 1 }]];
    }
    if (sql.includes("splitter_name")) {
      return [[
        {
          id: 1,
          title: "Lunch",
          description: "",
          amount: "40.00",
          expense_date: "2026-12-01",
          split_method: "equal",
          paid_by_user_id: 5,
          created_by_user_id: 7,
          user_id: 6,
          splitter_name: "Ben",
          share_amount: "20.00",
        },
      ]];
    }
    if (sql.includes("paid_by_name")) {
      return [[
        {
          id: 1,
          title: "Lunch",
          amount: "40.00",
          expense_date: "2026-12-01",
          split_method: "equal",
          paid_by_user_id: 5,
          created_by_user_id: 7,
          paid_by_name: "Asha",
          created_by_name: "Grace",
        },
      ]];
    }
    return [[]];
  });

  const res = await runController(getGroupMemberExpenseBreakdown, {
    params: { id: "9", userId: "5" },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.group_expenses_context[0], {
    id: 1,
    title: "Lunch",
    amount: "40.00",
    expense_date: "2026-12-01",
    split_method: "equal",
    paid_by: 5,
    created_by: 7,
  });
  assert.equal(res.body.user_expenses.length, 1);
  assert.equal(res.body.user_expenses[0].user_id, "6");
  assert.equal(res.body.user_expenses[0].share_total, "20.00");
  assert.equal(JSON.stringify(res.body).includes("₹"), false);

  const memberExpenseCalls = calls.filter(
    (call) => call.sql.includes("FROM expenses AS e")
  );
  assert.equal(memberExpenseCalls.length, 2);
  for (const call of memberExpenseCalls) {
    assert.ok(call.sql.includes("e.paid_by_user_id"));
    assert.ok(call.sql.includes("e.created_by_user_id"));
  }
});

test("getPersonalFinanceReport returns zero decimal summary for empty data", async () => {
  const { pool } = makePool(() => [[]]);

  const res = await runController(getPersonalFinanceReport, {
    user: { id: 5 },
    query: {},
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.total_income, "0.00");
  assert.equal(res.body.summary.total_expense, "0.00");
  assert.equal(res.body.summary.net_balance, "0.00");
  assert.deepEqual(res.body.monthly_breakdown, []);
  assert.deepEqual(res.body.transactions, []);
  assert.deepEqual(res.body.categories, []);
  assert.equal(JSON.stringify(res.body).includes("₹"), false);
});

test("getPersonalFinanceReport builds chronological paise-safe monthly breakdown", async () => {
  const { pool, calls } = makePool((sql) => {
    if (sql.includes("FROM personal_transactions AS pt")) {
      return [[
        {
          id: 1,
          type: "income",
          amount_paise: "10000",
          transaction_date: "2026-12-01",
          description: "Salary",
          payment_method: "bank_transfer",
          category_name: "Salary",
          category_type: "income",
        },
        {
          id: 2,
          type: "expense",
          amount_paise: "2500",
          transaction_date: new Date(2026, 11, 2),
          description: "Lunch",
          payment_method: "cash",
          category_name: "Food",
          category_type: "expense",
        },
        {
          id: 3,
          type: "income",
          amount_paise: "5000",
          transaction_date: "2026-11-15",
          description: "Bonus",
          payment_method: "cash",
          category_name: null,
          category_type: null,
        },
        {
          id: 4,
          type: "expense",
          amount_paise: "1000",
          transaction_date: "not-a-date",
          description: "Corrupt date",
          payment_method: "cash",
          category_name: null,
          category_type: null,
        },
      ]];
    }
    return [[]];
  });

  const res = await runController(getPersonalFinanceReport, {
    user: { id: 5 },
    query: {},
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.monthly_breakdown, [
    { month: "2026-11", income: "50.00", expense: "0.00", net: "50.00" },
    { month: "2026-12", income: "100.00", expense: "25.00", net: "75.00" },
  ]);
  assert.equal(res.body.monthly_breakdown[1].income.includes("₹"), false);
  assert.ok(
    calls.find((call) => call.sql.includes("FROM personal_transactions")).sql.includes(
      "DATE_FORMAT(pt.transaction_date, '%Y-%m-%d')"
    )
  );
  assert.doesNotThrow(() => JSON.stringify(res.body));
});

test("getPersonalFinanceReport returns a zero row for a selected month without transactions", async () => {
  const { pool } = makePool(() => [[]]);

  const res = await runController(getPersonalFinanceReport, {
    user: { id: 5 },
    query: { month: "2026-10" },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.month, "2026-10");
  assert.deepEqual(res.body.monthly_breakdown, [
    { month: "2026-10", income: "0.00", expense: "0.00", net: "0.00" },
  ]);
});

test("getPersonalFinanceReport does not double-count category totals into the summary", async () => {
  const { pool } = makePool((sql) => {
    if (sql.includes("FROM personal_transactions AS pt")) {
      return [[
        {
          id: 1,
          type: "income",
          amount_paise: "10000",
          transaction_date: "2026-12-01",
          description: "Salary",
          payment_method: "bank_transfer",
          category_name: "Salary",
          category_type: "income",
        },
        {
          id: 2,
          type: "expense",
          amount_paise: "2500",
          transaction_date: "2026-12-02",
          description: "Lunch",
          payment_method: "cash",
          category_name: "Food",
          category_type: "expense",
        },
      ]];
    }
    if (sql.includes("FROM personal_categories AS pc")) {
      return [[
        {
          id: 10,
          name: "Salary",
          type: "income",
          total_amount: "10000",
          transaction_count: 1,
        },
        {
          id: 11,
          name: "Food",
          type: "expense",
          total_amount: "2500",
          transaction_count: 1,
        },
      ]];
    }
    return [[]];
  });

  const res = await runController(getPersonalFinanceReport, {
    user: { id: 5 },
    query: {},
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.total_income, "100.00");
  assert.equal(res.body.summary.total_expense, "25.00");
  assert.equal(res.body.summary.net_balance, "75.00");
  assert.equal(res.body.categories[0].total_amount, "100.00");
  assert.equal(res.body.categories[0].total_amount_paise, "10000");
  assert.equal(typeof res.body.categories[0].total_amount_paise, "string");
  assert.equal(res.body.categories[0].transaction_count, 1);
  assert.equal(res.body.transactions[0].transactions[0].amount, "100.00");
  assert.doesNotThrow(() => JSON.stringify(res.body));
  assert.equal(JSON.stringify(res.body).includes("₹"), false);
});

test("getCategorySpendingSummary returns serializable string paise totals", async () => {
  const { pool } = makePool(() => [[
    {
      id: 1,
      name: "Food",
      type: "expense",
      total_amount: "50000",
      transaction_count: 3,
    },
    {
      id: 2,
      name: "Salary",
      type: "income",
      total_amount: "100000",
      transaction_count: 1,
    },
  ]]);

  const res = await runController(getCategorySpendingSummary, {
    user: { id: 5 },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.category_summary[0].total_amount, "500.00");
  assert.equal(res.body.category_summary[0].total_amount_paise, "50000");
  assert.equal(typeof res.body.category_summary[0].total_amount_paise, "string");
  assert.equal(res.body.category_summary[1].total_amount_paise, "100000");
  assert.equal(res.body.totals.total_income, "1000.00");
  assert.equal(res.body.totals.total_expense, "500.00");
  assert.equal(res.body.totals.net_balance, "500.00");
  assert.doesNotThrow(() => JSON.stringify(res.body));
  assert.equal(JSON.stringify(res.body).includes("₹"), false);
});

test("getAllGroupsExpenseSummary returns decimal rupee totals", async () => {
  const { pool } = makePool((sql) => {
    if (sql.includes("FROM spend_groups")) {
      return [[{ id: 9, name: "Trip", description: "Beach" }]];
    }
    if (sql.includes("COALESCE(SUM(e.amount)")) {
      return [[{ total_expenses: "125.50" }]];
    }
    return [[]];
  });

  const res = await runController(getAllGroupsExpenseSummary, {
    user: { id: 5 },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.group_summaries.length, 1);
  assert.equal(res.body.group_summaries[0].group_name, "Trip");
  assert.equal(res.body.group_summaries[0].total_expenses, "125.50");
  assert.doesNotThrow(() => JSON.stringify(res.body));
  assert.equal(JSON.stringify(res.body).includes("₹"), false);
});

test("getMonthlySummaryReport returns decimal values and zero-filled months", async () => {
  const { pool } = makePool(() => [[
    { yr: 2026, mo: 12, income_total: "10000", expense_total: "2500" },
  ]]);

  const res = await runController(getMonthlySummaryReport, {
    user: { id: 5 },
    pool,
  });

  assert.equal(res.statusCode, 200);
  assert.ok(Array.isArray(res.body.monthly_summary));
  assert.ok(res.body.monthly_summary.length >= 6);

  const december = res.body.monthly_summary.find(
    (month) => String(month.year) === "2026" && month.month_num === 12
  );
  assert.ok(december);
  assert.equal(december.income, "100.00");
  assert.equal(december.expense, "25.00");
  assert.equal(december.net, "75.00");

  for (const month of res.body.monthly_summary) {
    assert.equal(typeof month.income, "string");
    assert.equal(typeof month.expense, "string");
    assert.equal(typeof month.net, "string");
    assert.equal(month.income.includes("₹"), false);
    assert.equal(month.expense.includes("₹"), false);
    assert.equal(month.net.includes("₹"), false);
  }

  assert.doesNotThrow(() => JSON.stringify(res.body));
});
