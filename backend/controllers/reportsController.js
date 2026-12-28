import { parsePositiveInteger } from "../utils/expenseSplitCalculator.js";
import { decimalToPaise } from "../models/balanceModel.js";

const toPaiseBigInt = (value) => {
  if (value === null || value === undefined) return 0n;
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isFinite(value) ? BigInt(Math.round(value)) : 0n;
  const text = String(value).trim();
  if (text === "") return 0n;
  if (/^-?\d+$/.test(text)) return BigInt(text);
  if (/^-?\d+\.\d+$/.test(text)) return BigInt(Math.round(Number(text)));
  return 0n;
};

const parseMonth = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}$/.test(value)) {
    return null;
  }
  const [yText, mText] = value.split("-");
  const year = Number(yText);
  const month = Number(mText);
  if (year < 1000 || month < 1 || month > 12) {
    return null;
  }
  const start = `${yText}-${mText}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const end = `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`;
  return { month: `${yText}-${mText}`, start, end };
};

const formatPaise = (paise) => {
  const value = toPaiseBigInt(paise);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rupees = abs / 100n;
  const remainder = abs % 100n;
  const str = `${rupees.toString()}.${remainder.toString().padStart(2, "0")}`;
  return negative ? `-${str}` : str;
};

const formatPaiseDisplay = formatPaise;

const normalizeDateOnly = (value) => {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = value.getFullYear();
    const month = value.getMonth() + 1;
    const day = value.getDate();
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
};

export const getGroupExpenseReport = async (req, res, next, deps = {}) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    if (groupId === null) {
      return res.status(400).json({ message: "Valid group id is required" });
    }

    const pool = req.pool || (await import("../config/db.js")).default;
    const executor = deps.connection || deps.executor || deps.pool || pool;

    let connection;
    try {
      connection = await pool.getConnection();
    } catch (err) {
      return res.status(500).json({ message: "Database connection failed" });
    }

    try {
      // Get group info
      const [groupRows] = await connection.execute(
        "SELECT id, name, description FROM spend_groups WHERE id = ?",
        [groupId]
      );
      if (groupRows.length === 0) {
        return res.status(404).json({ message: "Group not found" });
      }
      const group = groupRows[0];

      // Get all expenses with split info and user names
      const [expenseRows] = await connection.execute(
        `SELECT e.id, e.title, e.description, e.amount, e.category, e.expense_date, e.split_method,
          e.paid_by_user_id, e.created_by_user_id,
          es.user_id, u.name AS user_name, es.share_amount
         FROM expenses AS e
         LEFT JOIN expense_splits AS es ON es.expense_id = e.id
         LEFT JOIN users AS u ON u.id = es.user_id
         WHERE e.group_id = ?
         ORDER BY e.expense_date DESC, e.id DESC`,
        [groupId]
      );

      // Get group members
      const [memberRows] = await connection.execute(
        `SELECT gm.user_id, u.name AS member_name, gm.role
         FROM group_members AS gm
         LEFT JOIN users AS u ON u.id = gm.user_id
         WHERE gm.group_id = ?
         ORDER BY gm.id ASC`,
        [groupId]
      );

      // Calculate per-expense breakdown
      const expenses = [];
      const expenseMap = new Map();

      for (const row of expenseRows) {
        const expenseId = row.id;
        if (!expenseMap.has(expenseId)) {
          expenseMap.set(expenseId, {
            id: expenseId,
            title: row.title,
            description: row.description || "",
            amount: row.amount,
            category: row.category || "",
            expense_date: row.expense_date,
            split_method: row.split_method || "equal",
            total_amount: 0n,
            splits: [],
            paid_by: null,
            created_by: null,
          });
        }

        const expense = expenseMap.get(expenseId);
        if (row.user_id !== null && row.share_amount !== null) {
          expense.splits.push({
            user_id: row.user_id,
            share_amount: row.share_amount,
            user_name: row.user_name || `User ${row.user_id}`,
          });
          expense.total_amount += decimalToPaise(row.share_amount);
        }

        // First row for this expense is the paid_by and created_by
        if (row.paid_by_user_id !== null && expense.paid_by === null) {
          expense.paid_by = row.paid_by_user_id;
        }
        if (row.created_by_user_id !== null && expense.created_by === null) {
          expense.created_by = row.created_by_user_id;
        }
      }

      // Convert to array and format
      const expenseArray = Array.from(expenseMap.values());
      let totalGroupExpenses = 0n;

      for (const exp of expenseArray) {
        totalGroupExpenses += exp.total_amount;
        exp.amount_display = formatPaiseDisplay(exp.total_amount);
      }

      const totalExpensesRupees = formatPaise(totalGroupExpenses);

      // Get user names for members
      const memberNames = new Map();
      for (const m of memberRows) {
        memberNames.set(Number(m.user_id), m.member_name || `User ${m.user_id}`);
      }

      // Build the report
      const report = {
        group: {
          id: group.id,
          name: group.name,
          description: group.description || "",
        },
        generated_at: new Date().toISOString(),
        total_expenses: totalExpensesRupees,
        expenses: expenseArray.map((exp) => ({
          id: exp.id,
          title: exp.title,
          description: exp.description,
          amount: exp.amount_display,
          category: exp.category,
          expense_date: exp.expense_date,
          split_method: exp.split_method,
          total_amount: exp.amount_display,
          split_count: exp.splits.length,
          splits: exp.splits.map((s) => ({
            user_id: s.user_id,
            user_name: s.user_name,
            share_amount: formatPaiseDisplay(decimalToPaise(s.share_amount)),
          })),
          paid_by: exp.paid_by !== null ? `User ${exp.paid_by}` : null,
          created_by: exp.created_by !== null ? `User ${exp.created_by}` : null,
        })),
        member_breakdown: memberRows.map((m) => ({
          user_id: m.user_id,
          member_name: m.member_name || `User ${m.user_id}`,
          role: m.role || "member",
        })),
      };

      return res.status(200).json(report);
    } finally {
      if (connection && typeof connection.release === "function") {
        try {
          connection.release();
        } catch (e) {
          // ignore
        }
      }
    }
  } catch (error) {
    return next(error);
  }
};

export const getPersonalFinanceReport = async (req, res, next) => {
  try {
    const userId = parsePositiveInteger(req.user && req.user.id);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    let monthFilter = null;
    if (req.query.month !== undefined) {
      monthFilter = parseMonth(req.query.month);
      if (!monthFilter) {
        return res.status(400).json({ message: "month must be in YYYY-MM format" });
      }
    }

    const pool = req.pool || (await import("../config/db.js")).default;
    let connection;
    try {
      connection = await pool.getConnection();
    } catch (err) {
      return res.status(500).json({ message: "Database connection failed" });
    }

    try {
      let txSql = `
        SELECT pt.id, pt.type, pt.amount_paise,
          DATE_FORMAT(pt.transaction_date, '%Y-%m-%d') AS transaction_date,
          pt.description, pt.payment_method,
          pc.name AS category_name, pc.type AS category_type
        FROM personal_transactions AS pt
        LEFT JOIN personal_categories AS pc ON pc.id = pt.category_id AND pc.user_id = pt.user_id
        WHERE pt.user_id = ?
      `;
      let txParams = [userId];

      if (monthFilter) {
        txSql += " AND pt.transaction_date >= ? AND pt.transaction_date < ?";
        txParams.push(monthFilter.start, monthFilter.end);
      }

      const [txRows] = await connection.execute(txSql, txParams);

      let catSql = `
        SELECT pc.id, pc.name, pc.type, SUM(pt.amount_paise) AS total_amount,
          COUNT(pt.id) AS transaction_count
        FROM personal_categories AS pc
        LEFT JOIN personal_transactions AS pt ON pt.category_id = pc.id AND pt.user_id = pc.user_id
        WHERE pc.user_id = ?
      `;
      let catParams = [userId];

      if (monthFilter) {
        catSql += " AND pt.transaction_date >= ? AND pt.transaction_date < ?";
        catParams.push(monthFilter.start, monthFilter.end);
      }
      catSql += " GROUP BY pc.id, pc.name, pc.type";

      const [catRows] = await connection.execute(catSql, catParams);

      // Calculate totals
      let totalIncome = 0n;
      let totalExpense = 0n;

      const txMap = {};
      const monthTotals = new Map();
      if (monthFilter) {
        monthTotals.set(monthFilter.month, { income: 0n, expense: 0n });
      }

      for (const row of txRows) {
        const amount = toPaiseBigInt(row.amount_paise);
        const dateKey = normalizeDateOnly(row.transaction_date);
        if (row.type === "income") {
          totalIncome += amount;
        } else {
          totalExpense += amount;
        }

        if (dateKey) {
          const monthKey = dateKey.slice(0, 7);
          const bucket = monthTotals.get(monthKey) || { income: 0n, expense: 0n };
          if (row.type === "income") {
            bucket.income += amount;
          } else {
            bucket.expense += amount;
          }
          monthTotals.set(monthKey, bucket);
        }

        const key = dateKey || String(row.transaction_date ?? "");
        if (!txMap[key]) txMap[key] = [];
        txMap[key].push({
          id: row.id,
          type: row.type,
          amount: formatPaiseDisplay(amount),
          transaction_date: dateKey || row.transaction_date,
          description: row.description || "",
          payment_method: row.payment_method || "",
          category: row.category_name || "Uncategorized",
        });
      }

      const monthly_breakdown = Array.from(monthTotals.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, totals]) => ({
          month,
          income: formatPaise(totals.income),
          expense: formatPaise(totals.expense),
          net: formatPaise(totals.income - totals.expense),
        }));

      // Category breakdown
      const categories = [];
      for (const row of catRows) {
        const amount = toPaiseBigInt(row.total_amount);
        categories.push({
          id: row.id,
          name: row.name,
          type: row.type,
          total_amount: formatPaiseDisplay(amount),
          total_amount_paise: amount.toString(),
          transaction_count: Number(row.transaction_count || 0),
        });
      }

      const summary = {
        total_income: formatPaise(totalIncome),
        total_expense: formatPaise(totalExpense),
        net_balance: formatPaise(totalIncome - totalExpense),
        month: monthFilter ? monthFilter.month : "all",
      };

      const report = {
        user_id: userId,
        generated_at: new Date().toISOString(),
        summary,
        monthly_breakdown,
        transactions: Object.keys(txMap).map((key) => ({
          date: key,
          transactions: txMap[key],
        })),
        categories,
      };

      return res.status(200).json(report);
    } finally {
      if (connection && typeof connection.release === "function") {
        try {
          connection.release();
        } catch (e) {
          // ignore
        }
      }
    }
  } catch (error) {
    return next(error);
  }
};

export const getMonthlySummaryReport = async (req, res, next) => {
  try {
    const userId = parsePositiveInteger(req.user && req.user.id);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const pool = req.pool || (await import("../config/db.js")).default;
    let connection;
    try {
      connection = await pool.getConnection();
    } catch (err) {
      return res.status(500).json({ message: "Database connection failed" });
    }

    try {
      // Get monthly aggregates for the last 6 months
      const startDateObj = new Date();
      startDateObj.setMonth(startDateObj.getMonth() - 6);
      const startDate = startDateObj.toISOString().slice(0, 10);

      const [rows] = await connection.execute(
        `SELECT YEAR(transaction_date) AS yr, MONTH(transaction_date) AS mo,
          SUM(CASE WHEN type = 'income' THEN amount_paise ELSE 0 END) AS income_total,
          SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END) AS expense_total
         FROM personal_transactions
        WHERE user_id = ? AND transaction_date >= ?
        GROUP BY YEAR(transaction_date), MONTH(transaction_date)
        ORDER BY yr DESC, mo DESC
        LIMIT 6`,
        [userId, startDate]
      );

      const months = [];
      const monthNames = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
      ];

      for (const row of rows) {
        const moIndex = row.mo - 1;
        const incomeTotal = toPaiseBigInt(row.income_total);
        const expenseTotal = toPaiseBigInt(row.expense_total);
        months.push({
          month: monthNames[moIndex],
          year: String(row.yr),
          month_num: row.mo,
          income: formatPaise(incomeTotal),
          expense: formatPaise(expenseTotal),
          net: formatPaise(incomeTotal - expenseTotal),
        });
      }

      // Fill in missing months with zeros
      const presentMonths = new Set(months.map((m) => `${m.year}-${String(m.month_num).padStart(2, "0")}`));
      for (let i = 0; i < 6; i++) {
        const date = new Date();
        date.setMonth(date.getMonth() - i);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
        if (!presentMonths.has(key)) {
          months.push({
            month: monthNames[date.getMonth()],
            year: String(date.getFullYear()),
            month_num: date.getMonth() + 1,
            income: "0.00",
            expense: "0.00",
            net: "0.00",
          });
        }
      }

      // Reverse to chronological order
      months.reverse();

      return res.status(200).json({
        user_id: userId,
        generated_at: new Date().toISOString(),
        monthly_summary: months,
      });
    } finally {
      if (connection && typeof connection.release === "function") {
        try {
          connection.release();
        } catch (e) {
          // ignore
        }
      }
    }
  } catch (error) {
    return next(error);
  }
};

export const getCategorySpendingSummary = async (req, res, next) => {
  try {
    const userId = parsePositiveInteger(req.user && req.user.id);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const pool = req.pool || (await import("../config/db.js")).default;
    let connection;
    try {
      connection = await pool.getConnection();
    } catch (err) {
      return res.status(500).json({ message: "Database connection failed" });
    }

    try {
      const [rows] = await connection.execute(
        `SELECT pc.id, pc.name, pc.type,
          SUM(pt.amount_paise) AS total_amount,
          COUNT(pt.id) AS transaction_count
         FROM personal_categories AS pc
         LEFT JOIN personal_transactions AS pt ON pt.category_id = pc.id AND pt.user_id = pc.user_id
        WHERE pc.user_id = ?
        GROUP BY pc.id, pc.name, pc.type
        ORDER BY total_amount DESC`,
        [userId]
      );

      const categories = [];
      let totalIncome = 0n;
      let totalExpense = 0n;

      for (const row of rows) {
        const amount = toPaiseBigInt(row.total_amount);
        categories.push({
          id: row.id,
          name: row.name,
          type: row.type,
          total_amount: formatPaiseDisplay(amount),
          total_amount_paise: amount.toString(),
          transaction_count: row.transaction_count,
        });
        if (row.type === "income") {
          totalIncome += amount;
        } else {
          totalExpense += amount;
        }
      }

      return res.status(200).json({
        user_id: userId,
        generated_at: new Date().toISOString(),
        category_summary: categories,
        totals: {
          total_income: formatPaise(totalIncome),
          total_expense: formatPaise(totalExpense),
          net_balance: formatPaise(totalIncome - totalExpense),
        },
      });
    } finally {
      if (connection && typeof connection.release === "function") {
        try {
          connection.release();
        } catch (e) {
          // ignore
        }
      }
    }
  } catch (error) {
    return next(error);
  }
};

export const getGroupMemberExpenseBreakdown = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    const userId = parsePositiveInteger(req.params.userId);
    if (groupId === null || userId === null) {
      return res.status(400).json({ message: "Valid group id and user id are required" });
    }

    const pool = req.pool || (await import("../config/db.js")).default;
    let connection;
    try {
      connection = await pool.getConnection();
    } catch (err) {
      return res.status(500).json({ message: "Database connection failed" });
    }

    try {
      // Verify user is member of group
      const [memberRows] = await connection.execute(
        `SELECT id FROM group_members WHERE group_id = ? AND user_id = ?`,
        [groupId, userId]
      );
      if (memberRows.length === 0) {
        return res.status(403).json({ message: "User is not a member of this group" });
      }

      // Get expenses for this group where this user was paid_by or created_by
      const [expenseRows] = await connection.execute(
        `SELECT e.id, e.title, e.description, e.amount, e.expense_date, e.split_method,
          e.paid_by_user_id, e.created_by_user_id,
          es.user_id, u2.name AS splitter_name, es.share_amount
         FROM expenses AS e
         LEFT JOIN expense_splits AS es ON es.expense_id = e.id AND es.user_id != ?
         LEFT JOIN users AS u2 ON u2.id = es.user_id
         WHERE e.group_id = ? AND (e.paid_by_user_id = ? OR es.user_id = ?)
         ORDER BY e.expense_date DESC, e.id DESC`,
        [userId, groupId, userId, userId]
      );

      // Get all group expenses for context
      const [allExpenses] = await connection.execute(
        `SELECT e.id, e.title, e.amount, e.expense_date, e.split_method,
          e.paid_by_user_id, e.created_by_user_id,
          u1.name AS paid_by_name, u2.name AS created_by_name
         FROM expenses AS e
         LEFT JOIN users AS u1 ON u1.id = e.paid_by_user_id
         LEFT JOIN users AS u2 ON u2.id = e.created_by_user_id
         WHERE e.group_id = ?
         ORDER BY e.expense_date DESC, e.id DESC`,
        [groupId]
      );

      // Calculate user's shares and payments
      const userShares = {};
      const userPayments = {};

      for (const row of expenseRows) {
        if (row.share_amount !== null) {
          const uId = Number(row.user_id);
          if (!userShares[uId]) userShares[uId] = 0n;
          userShares[uId] += decimalToPaise(row.share_amount);
        }
        if (row.paid_by_user_id !== null && row.paid_by_user_id !== userId) {
          // Other users paid; user's share
          if (row.user_id !== userId && row.user_id !== null) {
            const uId = Number(row.user_id);
            if (!userShares[uId]) userShares[uId] = 0n;
          }
        }
        if (row.paid_by_user_id === userId) {
          // User paid this expense
          const expenseKey = row.id;
          if (!userPayments[expenseKey]) userPayments[expenseKey] = 0n;
          userPayments[expenseKey] += decimalToPaise(row.amount);
        }
      }

      // Build breakdown
      const breakdown = {
        group_id: groupId,
        user_id: userId,
        user_expenses: [],
        group_expenses_context: allExpenses.map((e) => ({
          id: e.id,
          title: e.title,
          amount: e.amount,
          expense_date: e.expense_date,
          split_method: e.split_method,
          paid_by: e.paid_by_user_id,
          created_by: e.created_by_user_id,
        })),
      };

      // User's expense breakdown (expenses where user has a share)
      for (const [uId, totalShare] of Object.entries(userShares)) {
        breakdown.user_expenses.push({
          user_id: uId,
          share_total: formatPaiseDisplay(totalShare),
          transaction_count: 0, // will be populated if needed
        });
      }

      return res.status(200).json(breakdown);
    } finally {
      if (connection && typeof connection.release === "function") {
        try {
          connection.release();
        } catch (e) {
          // ignore
        }
      }
    }
  } catch (error) {
    return next(error);
  }
};

export const getAllGroupsExpenseSummary = async (req, res, next) => {
  try {
    const userId = parsePositiveInteger(req.user && req.user.id);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const pool = req.pool || (await import("../config/db.js")).default;
    let connection;
    try {
      connection = await pool.getConnection();
    } catch (err) {
      return res.status(500).json({ message: "Database connection failed" });
    }

    try {
      // Get all groups user is member of
      const [groups] = await connection.execute(
        `SELECT sg.id, sg.name, sg.description
         FROM spend_groups AS sg
         INNER JOIN group_members AS gm ON gm.group_id = sg.id
         WHERE gm.user_id = ?
         ORDER BY sg.name ASC`,
        [userId]
      );

      const summaries = [];
      for (const group of groups) {
        const [data] = await connection.execute(
          `SELECT COALESCE(SUM(e.amount), 0) AS total_expenses
           FROM expenses AS e
           WHERE e.group_id = ?`,
          [group.id]
        );

        const totalExpenses = decimalToPaise(data[0]?.total_expenses ?? 0);

        summaries.push({
          group_id: group.id,
          group_name: group.name,
          group_description: group.description || "",
          total_expenses: formatPaise(totalExpenses),
        });
      }

      return res.status(200).json({
        user_id: userId,
        generated_at: new Date().toISOString(),
        group_summaries: summaries,
      });
    } finally {
      if (connection && typeof connection.release === "function") {
        try {
          connection.release();
        } catch (e) {
          // ignore
        }
      }
    }
  } catch (error) {
    return next(error);
  }
};