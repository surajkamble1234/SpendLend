import pool from "../config/db.js";

const buildMembershipPlaceholders = (userIds) => userIds.map(() => "?").join(", ");

const lockGroupMembersForUsers = async (connection, groupId, userIds) => {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return new Set();
  }

  const uniqueIds = [...new Set(userIds)].sort((a, b) => a - b);
  const placeholders = buildMembershipPlaceholders(uniqueIds);
  const sqlQuery = `
    SELECT user_id
    FROM group_members
    WHERE group_id = ? AND user_id IN (${placeholders})
    FOR UPDATE
  `;

  const [rows] = await connection.execute(sqlQuery, [groupId, ...uniqueIds]);
  return new Set(rows.map((row) => Number(row.user_id)));
};

export const createExpenseWithSplits = async (expenseData, splits, membershipUserIds = []) => {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    if (membershipUserIds.length > 0) {
      const lockedMembers = await lockGroupMembersForUsers(
        connection,
        expenseData.groupId,
        membershipUserIds
      );
      const missingUser = membershipUserIds.find(
        (userId) => !lockedMembers.has(Number(userId))
      );

      if (missingUser) {
        const membershipError = new Error(
          "Payer and participants must be current group members"
        );
        membershipError.statusCode = 400;
        throw membershipError;
      }
    }

    const insertExpenseQuery = `
      INSERT INTO expenses (
        group_id,
        paid_by_user_id,
        created_by_user_id,
        title,
        description,
        amount,
        category,
        expense_date,
        split_method
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const [expenseResult] = await connection.execute(insertExpenseQuery, [
      expenseData.groupId,
      expenseData.paidByUserId,
      expenseData.createdByUserId,
      expenseData.title,
      expenseData.description,
      expenseData.amount,
      expenseData.category,
      expenseData.expenseDate,
      expenseData.splitMethod,
    ]);

    const expenseId = expenseResult.insertId;
    const insertSplitQuery = `
      INSERT INTO expense_splits (expense_id, user_id, share_amount)
      VALUES (?, ?, ?)
    `;

    for (const split of splits) {
      await connection.execute(insertSplitQuery, [
        expenseId,
        split.userId,
        split.shareAmount,
      ]);
    }

    await connection.commit();

    return {
      id: expenseId,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Expense create transaction rollback failed:", rollbackError.message);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
};

export const getExpensesByGroupId = async (groupId) => {
  const sqlQuery = `
    SELECT
      e.id,
      e.group_id,
      e.paid_by_user_id,
      e.created_by_user_id,
      e.title,
      e.description,
      e.amount,
      e.category,
      DATE_FORMAT(e.expense_date, '%Y-%m-%d') AS expense_date,
      e.split_method,
      e.created_at,
      e.updated_at,
      u.name AS paid_by_name,
      u.email AS paid_by_email
    FROM expenses AS e
    INNER JOIN users AS u ON u.id = e.paid_by_user_id
    WHERE e.group_id = ?
    ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
  `;

  const [rows] = await pool.execute(sqlQuery, [groupId]);
  return rows;
};

export const getExpenseById = async (groupId, expenseId) => {
  const sqlQuery = `
    SELECT
      e.id,
      e.group_id,
      e.paid_by_user_id,
      e.created_by_user_id,
      e.title,
      e.description,
      e.amount,
      e.category,
      DATE_FORMAT(e.expense_date, '%Y-%m-%d') AS expense_date,
      e.split_method,
      e.created_at,
      e.updated_at,
      u.name AS paid_by_name,
      u.email AS paid_by_email
    FROM expenses AS e
    INNER JOIN users AS u ON u.id = e.paid_by_user_id
    WHERE e.group_id = ? AND e.id = ?
    LIMIT 1
  `;

  const [rows] = await pool.execute(sqlQuery, [groupId, expenseId]);
  return rows[0] || null;
};

export const getExpenseSplitsByExpenseId = async (groupId, expenseId) => {
  const sqlQuery = `
    SELECT
      es.id,
      es.expense_id,
      es.user_id,
      es.share_amount,
      u.name,
      u.email
    FROM expense_splits AS es
    INNER JOIN expenses AS e ON e.id = es.expense_id
    INNER JOIN users AS u ON u.id = es.user_id
    WHERE e.group_id = ? AND es.expense_id = ?
    ORDER BY u.name ASC, u.id ASC
  `;

  const [rows] = await pool.execute(sqlQuery, [groupId, expenseId]);
  return rows;
};

export const updateExpenseWithSplits = async (
  expenseId,
  groupId,
  expenseData,
  splits,
  membershipUserIds = []
) => {
  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    if (membershipUserIds.length > 0) {
      const lockedMembers = await lockGroupMembersForUsers(
        connection,
        groupId,
        membershipUserIds
      );
      const missingUser = membershipUserIds.find(
        (userId) => !lockedMembers.has(Number(userId))
      );

      if (missingUser) {
        const membershipError = new Error(
          "Payer and participants must be current group members"
        );
        membershipError.statusCode = 400;
        throw membershipError;
      }
    }

    const updateExpenseQuery = `
      UPDATE expenses
      SET
        paid_by_user_id = ?,
        title = ?,
        description = ?,
        amount = ?,
        category = ?,
        expense_date = ?,
        split_method = ?
      WHERE id = ? AND group_id = ?
    `;

    const [updateResult] = await connection.execute(updateExpenseQuery, [
      expenseData.paidByUserId,
      expenseData.title,
      expenseData.description,
      expenseData.amount,
      expenseData.category,
      expenseData.expenseDate,
      expenseData.splitMethod,
      expenseId,
      groupId,
    ]);

    if (updateResult.affectedRows === 0) {
      await connection.rollback();
      transactionStarted = false;
      return { updated: false };
    }

    const deleteSplitsQuery = "DELETE FROM expense_splits WHERE expense_id = ?";
    await connection.execute(deleteSplitsQuery, [expenseId]);

    const insertSplitQuery = `
      INSERT INTO expense_splits (expense_id, user_id, share_amount)
      VALUES (?, ?, ?)
    `;

    for (const split of splits) {
      await connection.execute(insertSplitQuery, [
        expenseId,
        split.userId,
        split.shareAmount,
      ]);
    }

    await connection.commit();

    return { updated: true };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Expense update transaction rollback failed:", rollbackError.message);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
};

export const deleteExpense = async (groupId, expenseId) => {
  const sqlQuery = "DELETE FROM expenses WHERE id = ? AND group_id = ?";
  const [result] = await pool.execute(sqlQuery, [expenseId, groupId]);

  return {
    deleted: result.affectedRows > 0,
  };
};
