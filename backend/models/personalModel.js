import { createRequire } from "module";

const MAX_SAFE_PAISE = 9007199254740991n;

let _pool;
const getPool = async () => {
  if (_pool) return _pool;
  const mod = await import("../config/db.js");
  _pool = mod.default;
  return _pool;
};

const toDbId = (value) => value;

const mapCategory = (row) => ({
  id: Number(row.id),
  name: row.name,
  type: row.type,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const mapTransaction = (row) => ({
  id: Number(row.id),
  type: row.type,
  categoryId: row.category_id === null || row.category_id === undefined ? null : Number(row.category_id),
  categoryName: row.category_name ?? null,
  amountPaise: Number(row.amount_paise),
  transactionDate: row.transaction_date,
  description: row.description ?? null,
  paymentMethod: row.payment_method ?? null,
  note: row.note ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const listCategories = async ({ userId, type }, deps = {}) => {
  const db = deps.pool || await getPool();
  const params = [userId];
  let sql = `
    SELECT id, name, type, created_at, updated_at
    FROM personal_categories
    WHERE user_id = ?
  `;
  if (type) {
    sql += " AND type = ?";
    params.push(type);
  }
  sql += " ORDER BY type ASC, name ASC, id ASC";
  const [rows] = await db.execute(sql, params);
  return rows.map(mapCategory);
};

export const getCategoryById = async ({ userId, categoryId, type }, deps = {}) => {
  const db = deps.pool || await getPool();
  const params = [categoryId, userId];
  let sql = `
    SELECT id, name, type, created_at, updated_at
    FROM personal_categories
    WHERE id = ? AND user_id = ?
  `;
  if (type) {
    sql += " AND type = ?";
    params.push(type);
  }
  sql += " LIMIT 1";
  const [rows] = await db.execute(sql, params);
  return rows[0] ? mapCategory(rows[0]) : null;
};

export const createCategory = async ({ userId, name, type }, deps = {}) => {
  const db = deps.pool || await getPool();
  const [result] = await db.execute(
    `
      INSERT INTO personal_categories (user_id, name, type)
      VALUES (?, ?, ?)
    `,
    [userId, name, type]
  );
  return getCategoryById({ userId, categoryId: result.insertId, type }, deps);
};

export const renameCategory = async ({ userId, categoryId, name }, deps = {}) => {
  const db = deps.pool || await getPool();
  const [result] = await db.execute(
    `
      UPDATE personal_categories
      SET name = ?
      WHERE id = ? AND user_id = ?
    `,
    [name, categoryId, userId]
  );
  if (result.affectedRows === 0) {
    return null;
  }
  return getCategoryById({ userId, categoryId }, deps);
};

export const deleteCategoryAndDetachTransactions = async ({ userId, categoryId }, deps = {}) => {
  const db = deps.pool || await getPool();
  const connection = await db.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const [categoryRows] = await connection.execute(
      `
        SELECT id
        FROM personal_categories
        WHERE id = ? AND user_id = ?
        FOR UPDATE
      `,
      [categoryId, userId]
    );

    if (categoryRows.length === 0) {
      await connection.rollback();
      transactionStarted = false;
      return { deleted: false };
    }

    await connection.execute(
      `
        UPDATE personal_transactions
        SET category_id = NULL
        WHERE user_id = ? AND category_id = ?
      `,
      [userId, categoryId]
    );

    const [deleteResult] = await connection.execute(
      `
        DELETE FROM personal_categories
        WHERE id = ? AND user_id = ?
      `,
      [categoryId, userId]
    );

    if (deleteResult.affectedRows === 0) {
      throw new Error("Category delete failed after ownership check");
    }

    await connection.commit();
    transactionStarted = false;
    return { deleted: true };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Personal category delete rollback failed:", rollbackError.message);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
};

export const createTransaction = async (
  { userId, categoryId, type, amountPaise, transactionDate, description, paymentMethod, note },
  deps = {}
) => {
  const db = deps.pool || await getPool();
  const [result] = await db.execute(
    `
      INSERT INTO personal_transactions (
        user_id, category_id, type, amount_paise, transaction_date, description, payment_method, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [userId, categoryId, type, String(amountPaise), transactionDate, description, paymentMethod, note]
  );
  return getTransactionById({ userId, transactionId: result.insertId }, deps);
};

export const updateTransaction = async (
  { userId, transactionId, categoryId, type, amountPaise, transactionDate, description, paymentMethod, note },
  deps = {}
) => {
  const db = deps.pool || await getPool();
  const [result] = await db.execute(
    `
      UPDATE personal_transactions
      SET category_id = ?, type = ?, amount_paise = ?, transaction_date = ?, description = ?, payment_method = ?, note = ?
      WHERE id = ? AND user_id = ?
    `,
    [categoryId, type, String(amountPaise), transactionDate, description, paymentMethod, note, transactionId, userId]
  );
  if (result.affectedRows === 0) {
    return null;
  }
  return getTransactionById({ userId, transactionId }, deps);
};

export const deleteTransaction = async ({ userId, transactionId }, deps = {}) => {
  const db = deps.pool || await getPool();
  const [result] = await db.execute(
    `
      DELETE FROM personal_transactions
      WHERE id = ? AND user_id = ?
    `,
    [transactionId, userId]
  );
  return { deleted: result.affectedRows > 0 };
};

export const getTransactionById = async ({ userId, transactionId }, deps = {}) => {
  const db = deps.pool || await getPool();
  const [rows] = await db.execute(
    `
      SELECT
        t.id,
        t.type,
        t.category_id,
        c.name AS category_name,
        t.amount_paise,
        DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date,
        t.description,
        t.payment_method,
        t.note,
        t.created_at,
        t.updated_at
      FROM personal_transactions AS t
      LEFT JOIN personal_categories AS c
        ON c.id = t.category_id AND c.user_id = t.user_id AND c.type = t.type
      WHERE t.id = ? AND t.user_id = ?
      LIMIT 1
    `,
    [transactionId, userId]
  );
  return rows[0] ? mapTransaction(rows[0]) : null;
};

const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 100;
const DEFAULT_RECENT_LIMIT = 5;

const normalizeListLimit = (value) => {
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > MAX_LIST_LIMIT) {
    return DEFAULT_LIST_LIMIT;
  }
  return limit;
};

const normalizeOffset = (value) => {
  const offset = Number(value);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return 0;
  }
  return offset;
};

const normalizeRecentLimit = (value) => {
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > MAX_LIST_LIMIT) {
    return DEFAULT_RECENT_LIMIT;
  }
  return limit;
};

export const listTransactions = async (
  { userId, type, monthStart, monthEnd, categoryId, limit, offset },
  deps = {}
) => {
  const db = deps.pool || await getPool();
  const where = ["t.user_id = ?"];
  const params = [userId];

  if (type) {
    where.push("t.type = ?");
    params.push(type);
  }
  if (monthStart && monthEnd) {
    where.push("t.transaction_date >= ? AND t.transaction_date < ?");
    params.push(monthStart, monthEnd);
  }
  if (categoryId !== undefined) {
    where.push("t.category_id = ?");
    params.push(categoryId);
  }

  const safeLimit = normalizeListLimit(limit);
  const safeOffset = normalizeOffset(offset);

  const sql = `
    SELECT
      t.id,
      t.type,
      t.category_id,
      c.name AS category_name,
      t.amount_paise,
      DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date,
      t.description,
      t.payment_method,
      t.note,
      t.created_at,
      t.updated_at
    FROM personal_transactions AS t
    LEFT JOIN personal_categories AS c
      ON c.id = t.category_id AND c.user_id = t.user_id AND c.type = t.type
    WHERE ${where.join(" AND ")}
    ORDER BY t.transaction_date DESC, t.id DESC
    LIMIT ${safeLimit} OFFSET ${safeOffset}
  `;

  const [rows] = await db.execute(sql, params);
  return rows.map(mapTransaction);
};

export const getSummary = async ({ userId, monthStart, monthEnd, recentLimit }, deps = {}) => {
  const db = deps.pool || await getPool();
  const [totalsRows] = await db.execute(
    `
      SELECT
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END), 0) AS total_income_paise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS total_expense_paise,
        COUNT(*) AS transaction_count
      FROM personal_transactions
      WHERE user_id = ? AND transaction_date >= ? AND transaction_date < ?
    `,
    [userId, monthStart, monthEnd]
  );

  const totals = totalsRows[0] || {};
  const totalIncomePaise = Number(totals.total_income_paise || 0);
  const totalExpensePaise = Number(totals.total_expense_paise || 0);

  const safeRecentLimit = normalizeRecentLimit(recentLimit);

  const [recentRows] = await db.execute(
    `
      SELECT
        t.id,
        t.type,
        t.category_id,
        c.name AS category_name,
        t.amount_paise,
        DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date,
        t.description,
        t.payment_method,
        t.note,
        t.created_at,
        t.updated_at
      FROM personal_transactions AS t
      LEFT JOIN personal_categories AS c
        ON c.id = t.category_id AND c.user_id = t.user_id AND c.type = t.type
      WHERE t.user_id = ? AND t.transaction_date >= ? AND t.transaction_date < ?
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT ${safeRecentLimit}
    `,
    [userId, monthStart, monthEnd]
  );

  return {
    totalIncomePaise,
    totalExpensePaise,
    balancePaise: totalIncomePaise - totalExpensePaise,
    transactionCount: Number(totals.transaction_count || 0),
    recentTransactions: recentRows.map(mapTransaction),
  };
};

export const __testables = {
  MAX_SAFE_PAISE,
  mapCategory,
  mapTransaction,
};
