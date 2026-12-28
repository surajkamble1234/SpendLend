import test from "node:test";
import assert from "node:assert/strict";

import { buildBalanceNameMap, getBalanceDisplayName } from "./balanceDisplay.js";

test("builds a member name lookup from balance rows", () => {
  const names = buildBalanceNameMap([
    { userId: 2, name: "Asha" },
    { userId: 5, name: "  Ravi  " },
    { userId: 9, name: "" },
  ]);

  assert.equal(getBalanceDisplayName(names, 2), "Asha");
  assert.equal(getBalanceDisplayName(names, "5"), "Ravi");
  assert.equal(getBalanceDisplayName(names, 9), "User 9");
});

test("falls back to a user label when a balance member is missing", () => {
  const names = buildBalanceNameMap(null);

  assert.equal(getBalanceDisplayName(names, 7), "User 7");
});
