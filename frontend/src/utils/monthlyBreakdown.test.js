import test from "node:test";
import assert from "node:assert/strict";

import {
  formatMonthKey,
  getMonthlyBreakdownRows,
} from "./monthlyBreakdown.js";

test("formatMonthKey formats valid YYYY-MM keys", () => {
  assert.equal(formatMonthKey("2026-12"), "Dec 2026");
  assert.equal(formatMonthKey("2026-01"), "Jan 2026");
});

test("formatMonthKey rejects invalid month keys", () => {
  assert.equal(formatMonthKey("2026-13"), "");
  assert.equal(formatMonthKey("2026-00"), "");
  assert.equal(formatMonthKey("invalid"), "");
  assert.equal(formatMonthKey(null), "");
});

test("getMonthlyBreakdownRows returns chronological monthly rows", () => {
  const rows = getMonthlyBreakdownRows({
    monthly_breakdown: [
      { month: "2026-12", income: "100.00", expense: "25.00", net: "75.00" },
      { month: "2026-10", income: "0.00", expense: "10.00", net: "-10.00" },
    ],
  });

  assert.deepEqual(rows, [
    {
      monthKey: "2026-10",
      month: "Oct 2026",
      income: "0.00",
      expense: "10.00",
      net: "-10.00",
    },
    {
      monthKey: "2026-12",
      month: "Dec 2026",
      income: "100.00",
      expense: "25.00",
      net: "75.00",
    },
  ]);
});

test("getMonthlyBreakdownRows handles empty data and malformed rows", () => {
  assert.deepEqual(getMonthlyBreakdownRows(null), []);
  assert.deepEqual(getMonthlyBreakdownRows({}), []);
  assert.deepEqual(getMonthlyBreakdownRows({ monthly_breakdown: [] }), []);
  assert.deepEqual(
    getMonthlyBreakdownRows({
      monthly_breakdown: [
        null,
        { month: "invalid", income: "1.00", expense: "0.00", net: "1.00" },
        { month: "2026-13", income: "1.00", expense: "0.00", net: "1.00" },
      ],
    }),
    []
  );
});
