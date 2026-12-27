import { parsePositiveInteger } from "../utils/expenseSplitCalculator.js";

export const decimalToPaise = (value) => {
  if (value === null || value === undefined) return 0n;
  const str = typeof value === "number" ? String(value) : String(value).trim();
  if (str === "" || str === "0") return 0n;
  const negative = str.startsWith("-");
  const raw = negative ? str.slice(1) : str;
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid decimal amount: ${value}`);
  }
  const [rupeesText, fractionText = ""] = raw.split(".");
  const rupees = BigInt(rupeesText);
  const fractionPadded = (fractionText + "00").slice(0, 3); // 3rd digit for rounding
  const firstTwo = fractionPadded.slice(0, 2);
  const third = fractionPadded.slice(2, 3);
  let paise = rupees * 100n + BigInt(firstTwo);
  // DECIMAL(10,2) should not produce a 3rd digit, but round safely if present
  if (third && BigInt(third) >= 5n) {
    paise += 1n;
  }
  return negative ? -paise : paise;
};

export const formatPaise = (paise) => {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / 100n;
  const remainder = abs % 100n;
  const str = `${rupees.toString()}.${remainder.toString().padStart(2, "0")}`;
  return negative ? `-${str}` : str;
};

export const calculateGroupBalances = ({
  groupId,
  totalGroupExpensesPaise,
  currentMembers,
  involvedUsers,
  paidByUserRows,
  shareByUserRows,
}) => {
  const paidMap = new Map();
  for (const row of paidByUserRows) {
    const userId = Number(row.user_id);
    paidMap.set(userId, (paidMap.get(userId) || 0n) + decimalToPaise(row.total_paid));
  }

  const shareMap = new Map();
  for (const row of shareByUserRows) {
    const userId = Number(row.user_id);
    shareMap.set(userId, (shareMap.get(userId) || 0n) + decimalToPaise(row.total_share));
  }

  const currentMemberIds = new Set(currentMembers.map((m) => Number(m.id)));

  // Include all current members + all historical users involved in expenses/splits.
  const usersById = new Map();
  for (const user of involvedUsers) {
    usersById.set(Number(user.id), { id: Number(user.id), name: user.name });
  }
  for (const member of currentMembers) {
    const id = Number(member.id);
    if (!usersById.has(id)) {
      usersById.set(id, { id, name: member.name });
    }
  }

  const balances = [...usersById.values()]
    .map((user) => {
      const totalPaidPaise = paidMap.get(user.id) || 0n;
      const totalSharePaise = shareMap.get(user.id) || 0n;
      const netPaise = totalPaidPaise - totalSharePaise;
      return {
        userId: user.id,
        name: user.name,
        isCurrentMember: currentMemberIds.has(user.id),
        totalPaidPaise,
        totalSharePaise,
        netPaise,
      };
    })
    .sort((a, b) => {
      // Stable, readable order: current members first, then by name/id.
      if (a.isCurrentMember !== b.isCurrentMember) return a.isCurrentMember ? -1 : 1;
      const nameCmp = String(a.name || "").localeCompare(String(b.name || ""));
      if (nameCmp !== 0) return nameCmp;
      return a.userId - b.userId;
    });

  const netTotalPaise = balances.reduce((sum, b) => sum + b.netPaise, 0n);
  if (netTotalPaise !== 0n) {
    throw new Error("Balance calculation error: net balances do not sum to zero");
  }

  const settlements = computeSettlements(balances);

  return {
    groupId,
    totalGroupExpenses: formatPaise(totalGroupExpensesPaise),
    balances: balances.map((b) => ({
      userId: b.userId,
      name: b.name,
      isCurrentMember: b.isCurrentMember,
      totalPaid: formatPaise(b.totalPaidPaise),
      totalShare: formatPaise(b.totalSharePaise),
      netBalance: formatPaise(b.netPaise),
    })),
    settlements,
  };
};

export const computeSettlements = (balances) => {
  // Work on copies in paise (integers). Deterministic ordering by userId.
  const debtors = balances
    .filter((b) => b.netPaise < 0n)
    .map((b) => ({ userId: b.userId, remaining: -b.netPaise }))
    .sort((a, b) => a.userId - b.userId);
  const creditors = balances
    .filter((b) => b.netPaise > 0n)
    .map((b) => ({ userId: b.userId, remaining: b.netPaise }))
    .sort((a, b) => a.userId - b.userId);

  const settlements = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = debtor.remaining < creditor.remaining ? debtor.remaining : creditor.remaining;

    if (amount > 0n) {
      settlements.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amount: formatPaise(amount),
      });
      debtor.remaining -= amount;
      creditor.remaining -= amount;
    }

    if (debtor.remaining === 0n) i += 1;
    if (creditor.remaining === 0n) j += 1;
  }

  // Safety check: no leftover balances.
  const debtorLeft = debtors.reduce((s, d) => s + d.remaining, 0n);
  const creditorLeft = creditors.reduce((s, c) => s + c.remaining, 0n);
  if (debtorLeft !== 0n || creditorLeft !== 0n) {
    throw new Error("Settlement calculation error: unresolved balances remain");
  }

  return settlements;
};

const MAX_SAFE_PAISE = BigInt(Number.MAX_SAFE_INTEGER);

const parseOptionalPaise = (value, fieldName, userId) => {
  if (value === null || value === undefined) {
    return null;
  }

  let paise;
  try {
    paise = decimalToPaise(value);
  } catch {
    throw new Error(`Invalid ${fieldName} for user ${userId}`);
  }

  if (paise < 0n) {
    throw new Error(`${fieldName} for user ${userId} cannot be negative`);
  }

  return paise;
};

export const normalizePaymentBalances = (balancesInput) => {
  const rows = Array.isArray(balancesInput)
    ? balancesInput
    : balancesInput && Array.isArray(balancesInput.balances)
      ? balancesInput.balances
      : null;

  if (!rows) {
    throw new Error("Payment balance data must include a balances array");
  }

  const seenUserIds = new Set();

  // Historical users are accepted here: payment calculations depend on the
  // supplied balance rows, not on current group membership records.
  const normalized = rows.map((row) => {
    if (!row || typeof row !== "object") {
      throw new Error("Each balance row must be an object");
    }

    const userId = parsePositiveInteger(row.userId);
    if (userId === null) {
      throw new Error("Each balance row must have a valid user id");
    }
    if (seenUserIds.has(userId)) {
      throw new Error(`Duplicate balance row for user ${userId}`);
    }
    seenUserIds.add(userId);

    let netPaise;
    try {
      netPaise = decimalToPaise(row.netBalance);
    } catch {
      throw new Error(`Invalid net balance for user ${userId}`);
    }

    const totalPaidPaise = parseOptionalPaise(row.totalPaid, "total paid", userId);
    const totalSharePaise = parseOptionalPaise(row.totalShare, "total share", userId);
    if (
      totalPaidPaise !== null &&
      totalSharePaise !== null &&
      totalPaidPaise - totalSharePaise !== netPaise
    ) {
      throw new Error(`Inconsistent balance totals for user ${userId}`);
    }

    return {
      userId,
      name: row.name || `User ${userId}`,
      isCurrentMember: Boolean(row.isCurrentMember),
      totalPaidPaise,
      totalSharePaise,
      netPaise,
      paymentsMadePaise: 0n,
      paymentsReceivedPaise: 0n,
    };
  });

  const netTotalPaise = normalized.reduce((sum, row) => sum + row.netPaise, 0n);
  if (netTotalPaise !== 0n) {
    throw new Error("Payment balance data error: net balances do not sum to zero");
  }

  return normalized;
};

const parsePaymentAmountPaise = (payment) => {
  const hasAmountPaise =
    payment && Object.prototype.hasOwnProperty.call(payment, "amountPaise");
  const hasAmount = payment && Object.prototype.hasOwnProperty.call(payment, "amount");

  if (hasAmountPaise === hasAmount) {
    throw new Error("Payment must provide exactly one of amountPaise or amount");
  }

  let paise;

  if (hasAmountPaise) {
    const raw = payment.amountPaise;
    if (typeof raw === "bigint") {
      paise = raw;
    } else if (typeof raw === "number") {
      if (!Number.isSafeInteger(raw)) {
        throw new Error("Payment amount must be a positive safe integer paise value");
      }
      paise = BigInt(raw);
    } else if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
      paise = BigInt(raw.trim());
    } else {
      throw new Error("Payment amount must be a positive integer paise value");
    }
  } else {
    const raw = payment.amount;
    const text = typeof raw === "number" ? String(raw) : raw;
    if (typeof text !== "string" || !/^\d+(\.\d{1,2})?$/.test(text.trim())) {
      throw new Error("Payment amount must have at most 2 decimal places");
    }
    paise = decimalToPaise(text.trim());
  }

  if (paise <= 0n) {
    throw new Error("Payment amount must be greater than zero");
  }
  if (paise > MAX_SAFE_PAISE) {
    throw new Error("Payment amount is too large");
  }

  return paise;
};

const getPaymentIdentifier = (payment, requireIdentifier) => {
  const parts = [];

  if (
    payment.id !== undefined ||
    payment.paymentId !== undefined
  ) {
    const rawId = payment.id !== undefined ? payment.id : payment.paymentId;
    const paymentId = parsePositiveInteger(rawId);
    if (paymentId === null) {
      throw new Error("Payment id must be a valid positive integer");
    }
    parts.push(`id:${paymentId}`);
  }

  if (payment.clientReference !== undefined) {
    const reference =
      typeof payment.clientReference === "string" ? payment.clientReference.trim() : "";
    if (!reference) {
      throw new Error("Payment clientReference must be a non-empty string");
    }
    parts.push(`reference:${reference}`);
  }

  if (requireIdentifier && parts.length === 0) {
    throw new Error("Each recorded payment must have an id or clientReference");
  }

  return parts.length > 0 ? parts.join("|") : null;
};

const normalizePaymentRecord = (payment, { requireIdentifier = true } = {}) => {
  if (!payment || typeof payment !== "object") {
    throw new Error("Each payment must be an object");
  }

  const payerUserId = parsePositiveInteger(payment.payerUserId);
  const receiverUserId = parsePositiveInteger(payment.receiverUserId);

  if (payerUserId === null || receiverUserId === null) {
    throw new Error("Payment payer and receiver must have valid user ids");
  }
  if (payerUserId === receiverUserId) {
    throw new Error("Payment payer and receiver must be different users");
  }

  return {
    key: getPaymentIdentifier(payment, requireIdentifier),
    id: payment.id ?? payment.paymentId ?? null,
    clientReference: payment.clientReference ?? null,
    payerUserId,
    receiverUserId,
    amountPaise: parsePaymentAmountPaise(payment),
    paymentDate: payment.paymentDate ?? null,
    paymentMethod: payment.paymentMethod ?? null,
    note: payment.note ?? null,
  };
};

const applyPaymentToState = (
  state,
  payment,
  { allowHistoricalCredit = false } = {}
) => {
  const payer = state.find((row) => row.userId === payment.payerUserId);
  const receiver = state.find((row) => row.userId === payment.receiverUserId);

  if (!payer) {
    throw new Error(`Payment payer ${payment.payerUserId} is not present in balance data`);
  }
  if (!receiver) {
    throw new Error(`Payment receiver ${payment.receiverUserId} is not present in balance data`);
  }

  const payerHasExpenseActivity =
    payer.totalPaidPaise === null ||
    payer.totalSharePaise === null ||
    payer.totalPaidPaise !== 0n ||
    payer.totalSharePaise !== 0n;
  const isHistoricalCreditPayer =
    allowHistoricalCredit && payer.netPaise >= 0n && payerHasExpenseActivity;

  if (!isHistoricalCreditPayer) {
    if (payer.netPaise >= 0n) {
      throw new Error(`Payment payer ${payment.payerUserId} has no outstanding debt`);
    }
    if (receiver.netPaise <= 0n) {
      throw new Error(`Payment receiver ${payment.receiverUserId} has no outstanding credit`);
    }

    if (payment.amountPaise > -payer.netPaise) {
      throw new Error("Payment cannot exceed the payer's outstanding debt");
    }
    if (payment.amountPaise > receiver.netPaise) {
      throw new Error("Payment cannot exceed the receiver's outstanding credit");
    }
  }

  const payerDebtPaise = payer.netPaise < 0n ? -payer.netPaise : 0n;
  const receiverCreditPaise = receiver.netPaise > 0n ? receiver.netPaise : 0n;

  // One payment reduces payer debt and receiver credit by the same paise amount.
  payer.netPaise += payment.amountPaise;
  receiver.netPaise -= payment.amountPaise;
  payer.paymentsMadePaise += payment.amountPaise;
  receiver.paymentsReceivedPaise += payment.amountPaise;

  return {
    payerOutstandingBeforePaise: payerDebtPaise,
    payerRemainingPaise: payer.netPaise < 0n ? -payer.netPaise : 0n,
    receiverOutstandingBeforePaise: receiverCreditPaise,
    receiverRemainingPaise: receiver.netPaise > 0n ? receiver.netPaise : 0n,
  };
};

const applyRecordedPayments = (state, payments) => {
  if (payments === undefined || payments === null) {
    return [];
  }
  if (!Array.isArray(payments)) {
    throw new Error("Recorded payments must be an array");
  }

  // Stable payment ids/clientReferences prevent the same ledger row from being
  // applied twice by a caller that accidentally supplies duplicate records.
  const seenKeys = new Set();
  const applied = [];

  for (const rawPayment of payments) {
    const payment = normalizePaymentRecord(rawPayment, { requireIdentifier: true });
    if (seenKeys.has(payment.key)) {
      throw new Error(`Duplicate payment entry: ${payment.key}`);
    }
    seenKeys.add(payment.key);

    const effect = applyPaymentToState(state, payment, {
      allowHistoricalCredit: true,
    });
    applied.push({ ...payment, ...effect });
  }

  return applied;
};

const assertPaymentInvariant = (state) => {
  const netTotalPaise = state.reduce((sum, row) => sum + row.netPaise, 0n);
  if (netTotalPaise !== 0n) {
    throw new Error("Payment calculation error: net balances do not sum to zero");
  }

  const madeTotalPaise = state.reduce((sum, row) => sum + row.paymentsMadePaise, 0n);
  const receivedTotalPaise = state.reduce((sum, row) => sum + row.paymentsReceivedPaise, 0n);
  if (madeTotalPaise !== receivedTotalPaise) {
    throw new Error("Payment calculation error: payments made and received do not match");
  }
};

const formatAdjustedBalances = (state) =>
  state.map((row) => {
    const formatted = {
      userId: row.userId,
      name: row.name,
      isCurrentMember: row.isCurrentMember,
      netBalance: formatPaise(row.netPaise),
      paymentsMade: formatPaise(row.paymentsMadePaise),
      paymentsReceived: formatPaise(row.paymentsReceivedPaise),
    };

    if (row.totalPaidPaise !== null) {
      formatted.totalPaid = formatPaise(row.totalPaidPaise);
    }
    if (row.totalSharePaise !== null) {
      formatted.totalShare = formatPaise(row.totalSharePaise);
    }

    return formatted;
  });

export const applyPaymentsToBalances = ({
  groupId,
  balances,
  payments = [],
  totalGroupExpenses,
} = {}) => {
  const state = normalizePaymentBalances(balances);
  const applied = applyRecordedPayments(state, payments);

  assertPaymentInvariant(state);

  // Suggestions are recalculated from remaining net balances. Partial payments
  // can change which debtor/creditor pairs are suggested next.
  const settlements = computeSettlements(
    state.map((row) => ({ userId: row.userId, netPaise: row.netPaise }))
  );

  const result = {
    balances: formatAdjustedBalances(state),
    settlements,
    paymentsApplied: applied.map((payment) => ({
      id: payment.id,
      clientReference: payment.clientReference,
      payerUserId: payment.payerUserId,
      receiverUserId: payment.receiverUserId,
      amount: formatPaise(payment.amountPaise),
      amountPaise: payment.amountPaise.toString(),
      paymentDate: payment.paymentDate,
      paymentMethod: payment.paymentMethod,
      note: payment.note,
      payerOutstandingBefore: formatPaise(payment.payerOutstandingBeforePaise),
      payerRemainingAfter: formatPaise(payment.payerRemainingPaise),
      receiverOutstandingBefore: formatPaise(payment.receiverOutstandingBeforePaise),
      receiverRemainingAfter: formatPaise(payment.receiverRemainingPaise),
    })),
  };

  if (groupId !== undefined) {
    result.groupId = groupId;
  }
  if (totalGroupExpenses !== undefined) {
    result.totalGroupExpenses = totalGroupExpenses;
  }

  return result;
};

export const validateProposedPayment = ({
  balances,
  payments = [],
  payerUserId,
  receiverUserId,
  amount,
  amountPaise,
} = {}) => {
  const state = normalizePaymentBalances(balances);
  applyRecordedPayments(state, payments);

  const proposedInput = { payerUserId, receiverUserId };
  if (amountPaise !== undefined) {
    proposedInput.amountPaise = amountPaise;
  }
  if (amount !== undefined) {
    proposedInput.amount = amount;
  }

  const proposed = normalizePaymentRecord(proposedInput, {
    requireIdentifier: false,
  });
  const effect = applyPaymentToState(state, proposed);

  assertPaymentInvariant(state);

  return {
    valid: true,
    payerUserId: proposed.payerUserId,
    receiverUserId: proposed.receiverUserId,
    amountPaise: proposed.amountPaise.toString(),
    amount: formatPaise(proposed.amountPaise),
    payerOutstandingBefore: formatPaise(effect.payerOutstandingBeforePaise),
    payerRemainingAfter: formatPaise(effect.payerRemainingPaise),
    receiverOutstandingBefore: formatPaise(effect.receiverOutstandingBeforePaise),
    receiverRemainingAfter: formatPaise(effect.receiverRemainingPaise),
  };
};

export const getGroupBalanceData = async (groupId, deps = {}) => {
  // Keep pure calculation imports free of database side effects.
  const executor = deps.connection || deps.executor || deps.pool || (await import("../config/db.js")).default;

  const [totalRows] = await executor.execute(
    "SELECT COALESCE(SUM(amount), 0) AS total_group_expenses FROM expenses WHERE group_id = ?",
    [groupId]
  );

  const [paidRows] = await executor.execute(
    `SELECT paid_by_user_id AS user_id, SUM(amount) AS total_paid
     FROM expenses
     WHERE group_id = ?
     GROUP BY paid_by_user_id`,
    [groupId]
  );

  const [shareRows] = await executor.execute(
    `SELECT es.user_id, SUM(es.share_amount) AS total_share
     FROM expense_splits AS es
     INNER JOIN expenses AS e ON e.id = es.expense_id
     WHERE e.group_id = ?
     GROUP BY es.user_id`,
    [groupId]
  );

  const [memberRows] = await executor.execute(
    `SELECT u.id, u.name, gm.role
     FROM group_members AS gm
     INNER JOIN users AS u ON u.id = gm.user_id
     WHERE gm.group_id = ?
     ORDER BY gm.id ASC`,
    [groupId]
  );

  const [involvedRows] = await executor.execute(
    `SELECT DISTINCT u.id, u.name
      FROM users AS u
      WHERE u.id IN (
        SELECT user_id FROM group_members WHERE group_id = ?
        UNION
        SELECT paid_by_user_id FROM expenses WHERE group_id = ?
        UNION
        SELECT es.user_id
        FROM expense_splits AS es
        INNER JOIN expenses AS e ON e.id = es.expense_id
        WHERE e.group_id = ?
      )`,
    [groupId, groupId, groupId]
  );

  const { getGroupPayments, getPaymentInvolvedUsers } = await import("./paymentModel.js");
  const payments = await getGroupPayments(groupId, {
    pool: executor,
    allowMissingTableFallback: true,
  });
  const involvedUsersById = new Map();

  for (const user of involvedRows) {
    const userId = Number(user.id);
    involvedUsersById.set(userId, { id: userId, name: user.name });
  }
  for (const user of getPaymentInvolvedUsers(payments)) {
    if (!involvedUsersById.has(user.id)) {
      involvedUsersById.set(user.id, { id: user.id, name: user.name });
    }
  }

  return {
    totalGroupExpenses: totalRows[0]?.total_group_expenses ?? 0,
    paidByUserRows: paidRows,
    shareByUserRows: shareRows,
    currentMembers: memberRows,
    involvedUsers: [...involvedUsersById.values()],
    payments,
  };
};
