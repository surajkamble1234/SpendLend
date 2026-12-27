import {
  applyPaymentsToBalances,
  calculateGroupBalances,
  decimalToPaise,
  formatPaise,
  getGroupBalanceData,
  validateProposedPayment,
} from "./balanceModel.js";
import { parsePositiveInteger } from "../utils/expenseSplitCalculator.js";

const MAX_SAFE_PAISE = BigInt(Number.MAX_SAFE_INTEGER);

export const PAYMENT_HISTORY_SQL = `
SELECT
  p.id,
  p.group_id,
  p.payer_user_id,
  p.receiver_user_id,
  p.amount_paise,
  p.payment_date,
  p.payment_method,
  p.note,
  p.client_reference,
  p.created_by_user_id,
  p.created_at,
  payer.name AS payer_name,
  receiver.name AS receiver_name,
  creator.name AS created_by_name
FROM payments AS p
INNER JOIN users AS payer ON payer.id = p.payer_user_id
INNER JOIN users AS receiver ON receiver.id = p.receiver_user_id
INNER JOIN users AS creator ON creator.id = p.created_by_user_id
WHERE p.group_id = ?
ORDER BY p.payment_date ASC, p.id ASC
`;

export const PAYMENT_BY_REFERENCE_SQL = `
SELECT
  p.id,
  p.group_id,
  p.payer_user_id,
  p.receiver_user_id,
  p.amount_paise,
  p.payment_date,
  p.payment_method,
  p.note,
  p.client_reference,
  p.created_by_user_id,
  p.created_at,
  payer.name AS payer_name,
  receiver.name AS receiver_name,
  creator.name AS created_by_name
FROM payments AS p
INNER JOIN users AS payer ON payer.id = p.payer_user_id
INNER JOIN users AS receiver ON receiver.id = receiver_user_id
INNER JOIN users AS creator ON creator.id = p.created_by_user_id
WHERE p.client_reference = ?
LIMIT 1
`;

export const PAYMENT_BY_ID_SQL = `
SELECT
  p.id,
  p.group_id,
  p.payer_user_id,
  p.receiver_user_id,
  p.amount_paise,
  p.payment_date,
  p.payment_method,
  p.note,
  p.client_reference,
  p.created_by_user_id,
  p.created_at,
  payer.name AS payer_name,
  receiver.name AS receiver_name,
  creator.name AS created_by_name
FROM payments AS p
INNER JOIN users AS payer ON payer.id = p.payer_user_id
INNER JOIN users AS receiver ON receiver.id = receiver_user_id
INNER JOIN users AS creator ON creator.id = p.created_by_user_id
WHERE p.id = ?
LIMIT 1
`;

export const PAYMENT_INSERT_SQL = `
INSERT INTO payments (
  group_id,
  payer_user_id,
  receiver_user_id,
  amount_paise,
  payment_date,
  payment_method,
  note,
  client_reference,
  created_by_user_id
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

export const LOCK_CURRENT_MEMBER_SQL = `
SELECT user_id
FROM group_members
WHERE group_id = ? AND user_id = ?
FOR UPDATE
`;

export const LOCK_GROUP_SQL = `
SELECT id
FROM spend_groups
WHERE id = ?
FOR UPDATE
`;

export const LOCK_EXPENSES_SQL = `
SELECT id
FROM expenses
WHERE group_id = ?
ORDER BY id ASC
FOR UPDATE
`;

export const LOCK_EXISTING_PAYMENTS_SQL = `
SELECT id
FROM payments
WHERE group_id = ?
ORDER BY id ASC
FOR UPDATE
`;

export const buildLockExpenseSplitsSql = (count) => {
  const placeholders = Array.from({ length: count }, () => "?").join(", ");
  return `
SELECT id
FROM expense_splits
WHERE expense_id IN (${placeholders})
ORDER BY id ASC
FOR UPDATE
`;
};

const PAYMENT_METHODS = new Set(["cash", "upi", "bank_transfer", "card", "other"]);
const MAX_REFERENCE_LENGTH = 100;
const MAX_NOTE_LENGTH = 255;

const parseStoredPaise = (value) => {
  let text;

  if (typeof value === "bigint") {
    text = value.toString();
  } else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error("Invalid stored payment amount");
    }
    text = String(value);
  } else if (value !== null && value !== undefined) {
    text = String(value).trim();
  } else {
    text = "";
  }

  if (!/^\d+$/.test(text)) {
    throw new Error("Invalid stored payment amount");
  }

  const paise = BigInt(text);
  if (paise <= 0n || paise > MAX_SAFE_PAISE) {
    throw new Error("Invalid stored payment amount");
  }

  return paise.toString();
};

const formatDateOnly = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }
    return value.toISOString().slice(0, 10);
  }

  const text = String(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : text;
};

const optionalText = (value) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  return String(value);
};

export const mapPaymentRow = (row, expectedGroupId = null) => {
  if (!row || typeof row !== "object") {
    throw new Error("Invalid stored payment row");
  }

  const id = parsePositiveInteger(row.id);
  const groupId = parsePositiveInteger(row.group_id);
  const payerUserId = parsePositiveInteger(row.payer_user_id);
  const receiverUserId = parsePositiveInteger(row.receiver_user_id);
  const createdByUserId = parsePositiveInteger(row.created_by_user_id);

  if (id === null || groupId === null || payerUserId === null || receiverUserId === null || createdByUserId === null) {
    throw new Error("Invalid stored payment identifiers");
  }
  if (payerUserId === receiverUserId) {
    throw new Error("Invalid stored payment parties");
  }
  if (expectedGroupId !== null && expectedGroupId !== undefined) {
    const expected = parsePositiveInteger(expectedGroupId);
    if (expected === null || groupId !== expected) {
      throw new Error("Stored payment group mismatch");
    }
  }

  return {
    id,
    groupId,
    payerUserId,
    payerName: optionalText(row.payer_name) || `User ${payerUserId}`,
    receiverUserId,
    receiverName: optionalText(row.receiver_name) || `User ${receiverUserId}`,
    amountPaise: parseStoredPaise(row.amount_paise),
    paymentDate: formatDateOnly(row.payment_date),
    paymentMethod: optionalText(row.payment_method),
    note: optionalText(row.note),
    clientReference: optionalText(row.client_reference),
    createdByUserId,
    createdByName: optionalText(row.created_by_name) || `User ${createdByUserId}`,
    createdAt: row.created_at ?? null,
  };
};

export const toCalculationPayment = (payment) => {
  if (!payment || typeof payment !== "object") {
    throw new Error("Stored payment mapping is invalid");
  }

  const result = {
    id: payment.id,
    payerUserId: payment.payerUserId,
    receiverUserId: payment.receiverUserId,
    amountPaise: payment.amountPaise,
    paymentDate: payment.paymentDate ?? null,
    paymentMethod: payment.paymentMethod ?? null,
    note: payment.note ?? null,
  };

  if (payment.clientReference !== null && payment.clientReference !== undefined) {
    result.clientReference = payment.clientReference;
  }

  return result;
};

export const formatPaymentForApi = (payment) => {
  if (!payment || typeof payment !== "object") {
    throw new Error("Stored payment mapping is invalid");
  }

  return {
    id: payment.id,
    payerUserId: payment.payerUserId,
    payerName: payment.payerName,
    receiverUserId: payment.receiverUserId,
    receiverName: payment.receiverName,
    amount: formatPaise(BigInt(payment.amountPaise)),
    amountPaise: payment.amountPaise,
    paymentDate: payment.paymentDate ?? null,
    paymentMethod: payment.paymentMethod ?? null,
    note: payment.note ?? null,
    clientReference: payment.clientReference ?? null,
    createdByUserId: payment.createdByUserId,
    createdByName: payment.createdByName,
    createdAt: payment.createdAt ?? null,
  };
};

export const getPaymentInvolvedUsers = (payments) => {
  if (!Array.isArray(payments)) {
    throw new Error("Stored payments must be an array");
  }

  const users = new Map();
  for (const payment of payments) {
    if (!payment || typeof payment !== "object") {
      throw new Error("Invalid stored payment row");
    }

    for (const [id, name] of [
      [payment.payerUserId, payment.payerName],
      [payment.receiverUserId, payment.receiverName],
    ]) {
      const userId = parsePositiveInteger(id);
      if (userId === null) {
        throw new Error("Invalid stored payment participant");
      }
      if (!users.has(userId)) {
        users.set(userId, {
          id: userId,
          name: optionalText(name) || `User ${userId}`,
        });
      }
    }
  }

  return [...users.values()];
};

const httpError = (statusCode, message, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) {
    error.code = code;
  }
  return error;
};

export const isMissingPaymentsTableError = (error) => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const code = String(error.code || "").toUpperCase();
  const sqlMessage = String(error.sqlMessage || error.message || "").toLowerCase();
  const errno = Number(error.errno);

  const missingTableCode = code === "ER_NO_SUCH_TABLE" || errno === 1146;
  if (!missingTableCode) {
    return false;
  }

  return (
    sqlMessage.includes("spendlend.payments") ||
    sqlMessage.includes("`payments`") ||
    sqlMessage.includes("'payments'") ||
    /\bpayments\b/.test(sqlMessage)
  );
};

export const createPaymentStorageNotReadyError = () =>
  httpError(
    503,
    "Payment storage is not configured. Payment features are unavailable until database setup is completed.",
    "PAYMENT_STORAGE_NOT_READY"
  );

const normalizeAmountPaise = (value) => {
  let text;

  if (typeof value === "bigint") {
    text = value.toString();
  } else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw httpError(400, "amountPaise must be a positive safe integer number of paise");
    }
    text = String(value);
  } else if (typeof value === "string") {
    text = value.trim();
  } else {
    throw httpError(400, "amountPaise must be a positive integer number of paise");
  }

  if (!/^\d+$/.test(text)) {
    throw httpError(400, "amountPaise must be a positive integer number of paise");
  }

  const paise = BigInt(text);
  if (paise <= 0n) {
    throw httpError(400, "amountPaise must be greater than zero");
  }
  if (paise > MAX_SAFE_PAISE) {
    throw httpError(400, "amountPaise is too large");
  }

  return paise.toString();
};

const normalizePaymentDate = (value) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw httpError(400, "A valid paymentDate is required (YYYY-MM-DD)");
  }

  const [yearText, monthText, dayText] = text.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw httpError(400, "A valid paymentDate is required (YYYY-MM-DD)");
  }

  return text;
};

const normalizePaymentMethod = (value) => {
  const method = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!PAYMENT_METHODS.has(method)) {
    throw httpError(400, "paymentMethod must be cash, upi, bank_transfer, card, or other");
  }
  return method;
};

const normalizeNote = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw httpError(400, "note must be a string");
  }

  const note = value.trim();
  if (!note) {
    return null;
  }
  if (note.length > MAX_NOTE_LENGTH) {
    throw httpError(400, `note must be at most ${MAX_NOTE_LENGTH} characters`);
  }
  return note;
};

const normalizeClientReference = (value) => {
  const reference = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!reference) {
    throw httpError(400, "clientReference is required");
  }
  if (reference.length > MAX_REFERENCE_LENGTH) {
    throw httpError(400, `clientReference must be at most ${MAX_REFERENCE_LENGTH} characters`);
  }
  return reference;
};

const normalizePaymentRequest = (input) => {
  if (!input || typeof input !== "object") {
    throw httpError(400, "Payment data is required");
  }

  const groupId = parsePositiveInteger(input.groupId);
  const createdByUserId = parsePositiveInteger(input.createdByUserId);
  if (groupId === null) {
    throw httpError(404, "Group not found");
  }
  if (createdByUserId === null) {
    throw httpError(401, "Invalid or expired token");
  }

  const payload = input.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw httpError(400, "Payment data is required");
  }
  if (Object.prototype.hasOwnProperty.call(payload, "amount")) {
    throw httpError(400, "Only amountPaise is accepted");
  }

  const payerUserId = parsePositiveInteger(payload.payerUserId);
  const receiverUserId = parsePositiveInteger(payload.receiverUserId);
  if (payerUserId === null) {
    throw httpError(400, "A valid payerUserId is required");
  }
  if (receiverUserId === null) {
    throw httpError(400, "A valid receiverUserId is required");
  }
  if (payerUserId === receiverUserId) {
    throw httpError(400, "Payer and receiver must be different users");
  }

  return {
    groupId,
    createdByUserId,
    payerUserId,
    receiverUserId,
    amountPaise: normalizeAmountPaise(payload.amountPaise),
    paymentDate: normalizePaymentDate(payload.paymentDate),
    paymentMethod: normalizePaymentMethod(payload.paymentMethod),
    note: normalizeNote(payload.note),
    clientReference: normalizeClientReference(payload.clientReference),
  };
};

const hasSamePaymentFingerprint = (row, request) => {
  const payment = mapPaymentRow(row);

  return (
    payment.groupId === request.groupId &&
    payment.payerUserId === request.payerUserId &&
    payment.receiverUserId === request.receiverUserId &&
    payment.amountPaise === request.amountPaise &&
    payment.paymentDate === request.paymentDate &&
    payment.paymentMethod === request.paymentMethod &&
    (payment.note ?? null) === request.note &&
    payment.createdByUserId === request.createdByUserId
  );
};

const getPaymentByReference = async (connection, clientReference) => {
  const [rows] = await connection.execute(PAYMENT_BY_REFERENCE_SQL, [clientReference]);
  return rows[0] || null;
};

const getPaymentById = async (connection, paymentId) => {
  const [rows] = await connection.execute(PAYMENT_BY_ID_SQL, [paymentId]);
  return rows[0] || null;
};

const assertCallerMembership = async (connection, groupId, userId) => {
  const [rows] = await connection.execute(LOCK_CURRENT_MEMBER_SQL, [groupId, userId]);
  if (rows.length === 0) {
    throw httpError(404, "Group not found");
  }
};

const assertGroupExists = async (connection, groupId) => {
  const [rows] = await connection.execute(LOCK_GROUP_SQL, [groupId]);
  if (rows.length === 0) {
    throw httpError(404, "Group not found");
  }
};

const lockExpenseRows = async (connection, groupId) => {
  const [rows] = await connection.execute(LOCK_EXPENSES_SQL, [groupId]);
  const expenseIds = rows
    .map((row) => Number(row.id))
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a - b);

  if (expenseIds.length > 0) {
    await connection.execute(buildLockExpenseSplitsSql(expenseIds.length), expenseIds);
  }
};

const lockPaymentRows = async (connection, groupId) => {
  await connection.execute(LOCK_EXISTING_PAYMENTS_SQL, [groupId]);
};

const acquirePaymentLocks = async (connection, request) => {
  await assertCallerMembership(connection, request.groupId, request.createdByUserId);
  await assertGroupExists(connection, request.groupId);
  await lockExpenseRows(connection, request.groupId);
  await lockPaymentRows(connection, request.groupId);
};

const loadCalculationState = async (connection, request) => {
  const data = await getGroupBalanceData(request.groupId, { connection });
  const balances = calculateGroupBalances({
    groupId: request.groupId,
    totalGroupExpensesPaise: decimalToPaise(data.totalGroupExpenses),
    currentMembers: data.currentMembers,
    involvedUsers: data.involvedUsers,
    paidByUserRows: data.paidByUserRows,
    shareByUserRows: data.shareByUserRows,
  });

  return {
    balances,
    payments: data.payments.map(toCalculationPayment),
  };
};

const validatePaymentAgainstState = ({ balances, payments, request }) => {
  try {
    return validateProposedPayment({
      balances,
      payments,
      payerUserId: request.payerUserId,
      receiverUserId: request.receiverUserId,
      amountPaise: request.amountPaise,
    });
  } catch (error) {
    if (error && error.statusCode) {
      throw error;
    }
    throw httpError(400, error.message);
  }
};

const buildPaymentResponse = ({ groupId, idempotent, payment, adjusted, paymentsApplied = [] }) => ({
  groupId,
  idempotent,
  payment: formatPaymentForApi(payment),
  balances: adjusted.balances,
  settlements: adjusted.settlements,
  paymentsApplied,
});

const findAppliedPayment = (adjusted, payment) =>
  adjusted.paymentsApplied.find(
    (item) => item.id === payment.id && item.clientReference === payment.clientReference
  ) || null;

const isClientReferenceDuplicateError = (error) => {
  if (!error || error.code !== "ER_DUP_ENTRY") {
    return false;
  }

  const details = `${error.constraint || ""} ${error.sqlMessage || ""} ${error.message || ""}`;
  return /uniq_payments_client_reference|client_reference/i.test(details);
};

const resolveDuplicateRace = async (connection, request) => {
  const row = await getPaymentByReference(connection, request.clientReference);
  if (!row) {
    return null;
  }
  if (!hasSamePaymentFingerprint(row, request)) {
    throw httpError(409, "Client reference already used for a different payment");
  }

  const state = await loadCalculationState(connection, request);
  const adjusted = applyPaymentsToBalances({
    groupId: request.groupId,
    balances: state.balances,
    payments: state.payments,
  });
  const payment = mapPaymentRow(row, request.groupId);

  return {
    idempotent: true,
    statusCode: 200,
    body: buildPaymentResponse({
      groupId: request.groupId,
      idempotent: true,
      payment,
      adjusted,
    }),
  };
};

const classifyTransactionError = (error) => {
  if (!error || error.statusCode) {
    return error;
  }

  if (error.code === "ER_LOCK_DEADLOCK" || error.code === "ER_LOCK_WAIT_TIMEOUT") {
    return httpError(409, "Payment conflict; retry with the same clientReference");
  }
  if (isClientReferenceDuplicateError(error)) {
    return httpError(409, "Payment conflict; retry with the same clientReference");
  }

  return error;
};

export const recordGroupPayment = async (input, deps = {}) => {
  const request = normalizePaymentRequest(input);
  const pool = deps.pool || (deps.connection ? null : (await import("../config/db.js")).default);
  let connection;
  try {
    connection = deps.connection || (await pool.getConnection());
  } catch (error) {
    if (isMissingPaymentsTableError(error)) {
      throw createPaymentStorageNotReadyError();
    }
    throw error;
  }
  let transactionStarted = false;
  let primaryError = null;

  try {
    await connection.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await connection.beginTransaction();
    transactionStarted = true;

    await acquirePaymentLocks(connection, request);

    const existingRow = await getPaymentByReference(connection, request.clientReference);
    if (existingRow) {
      if (!hasSamePaymentFingerprint(existingRow, request)) {
        throw httpError(409, "Client reference already used for a different payment");
      }

      const state = await loadCalculationState(connection, request);
      const adjusted = applyPaymentsToBalances({
        groupId: request.groupId,
        balances: state.balances,
        payments: state.payments,
      });
      const payment = mapPaymentRow(existingRow, request.groupId);
      const result = {
        idempotent: true,
        statusCode: 200,
        body: buildPaymentResponse({
          groupId: request.groupId,
          idempotent: true,
          payment,
          adjusted,
        }),
      };

      await connection.commit();
      transactionStarted = false;
      primaryError = null;
      return result;
    }

    const state = await loadCalculationState(connection, request);
    validatePaymentAgainstState({
      balances: state.balances,
      payments: state.payments,
      request,
    });

    const [insertResult] = await connection.execute(PAYMENT_INSERT_SQL, [
      request.groupId,
      request.payerUserId,
      request.receiverUserId,
      request.amountPaise,
      request.paymentDate,
      request.paymentMethod,
      request.note,
      request.clientReference,
      request.createdByUserId,
    ]);
    const insertedRow = await getPaymentById(connection, insertResult.insertId);
    if (!insertedRow) {
      throw new Error("Stored payment could not be loaded");
    }

    const payment = mapPaymentRow(insertedRow, request.groupId);
    const adjusted = applyPaymentsToBalances({
      groupId: request.groupId,
      balances: state.balances,
      payments: [...state.payments, toCalculationPayment(payment)],
    });
    const applied = findAppliedPayment(adjusted, payment);
    const result = {
      idempotent: false,
      statusCode: 201,
      body: buildPaymentResponse({
        groupId: request.groupId,
        idempotent: false,
        payment,
        adjusted,
        paymentsApplied: applied ? [applied] : [],
      }),
    };

    await connection.commit();
    transactionStarted = false;
    primaryError = null;
    return result;
  } catch (error) {
    primaryError = error;

    if (isMissingPaymentsTableError(error)) {
      primaryError = createPaymentStorageNotReadyError();
    } else if (isClientReferenceDuplicateError(error)) {
      try {
        const replay = await resolveDuplicateRace(connection, request);
        if (replay) {
          await connection.commit();
          transactionStarted = false;
          primaryError = null;
          return replay;
        }
        primaryError = httpError(409, "Payment conflict; retry with the same clientReference");
      } catch (resolveError) {
        primaryError = resolveError;
      }
    }

    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        void rollbackError;
      }
      transactionStarted = false;
    }

    throw classifyTransactionError(primaryError);
  } finally {
    if (connection && typeof connection.release === "function") {
      try {
        connection.release();
      } catch (releaseError) {
        if (!primaryError) {
          throw releaseError;
        }
      }
    }
  }
};

export const getGroupPayments = async (groupId, deps = {}) => {
  const parsedGroupId = parsePositiveInteger(groupId);
  if (parsedGroupId === null) {
    throw new Error("Invalid group id");
  }

  const pool = deps.pool || (await import("../config/db.js")).default;
  try {
    const [rows] = await pool.execute(PAYMENT_HISTORY_SQL, [parsedGroupId]);
    return rows.map((row) => mapPaymentRow(row, parsedGroupId));
  } catch (error) {
    if (isMissingPaymentsTableError(error)) {
      if (deps && deps.allowMissingTableFallback) {
        return [];
      }
      throw createPaymentStorageNotReadyError();
    }
    throw error;
  }
};
