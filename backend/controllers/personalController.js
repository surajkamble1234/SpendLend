import {
  listCategories,
  getCategoryById,
  createCategory,
  renameCategory,
  deleteCategoryAndDetachTransactions,
  listTransactions,
  getTransactionById,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  getSummary,
} from "../models/personalModel.js";

const MAX_SAFE_PAISE = 9007199254740991;
const MAX_NAME_LENGTH = 50;
const MAX_DESCRIPTION_LENGTH = 255;
const MAX_NOTE_LENGTH = 255;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const DEFAULT_RECENT_LIMIT = 5;
const TRANSACTION_TYPES = new Set(["income", "expense"]);
const PAYMENT_METHODS = new Set(["cash", "upi", "bank_transfer", "card", "other"]);

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const parsePositiveId = (value) => {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const parseAmountPaise = (value) => {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_SAFE_PAISE) {
      return null;
    }
    return value;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return null;
  }
  if (value.length > 16) {
    // larger than MAX_SAFE_INTEGER string length can still be <= in rare cases; compare as BigInt
  }
  const asBigInt = BigInt(value);
  if (asBigInt <= 0n || asBigInt > BigInt(MAX_SAFE_PAISE)) {
    return null;
  }
  return Number(asBigInt);
};

const parseType = (value) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return TRANSACTION_TYPES.has(normalized) ? normalized : null;
};

const parsePaymentMethod = (value, { required = false } = {}) => {
  if (value === undefined || value === null || value === "") {
    return required ? { error: "Payment method is required" } : { value: null };
  }
  if (typeof value !== "string") {
    return { error: "Payment method is invalid" };
  }
  const normalized = value.trim().toLowerCase();
  if (!PAYMENT_METHODS.has(normalized)) {
    return { error: "Payment method is invalid" };
  }
  return { value: normalized };
};

const parseDateString = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return value;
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
  // compute next month
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const end = `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`;
  return { month: `${yText}-${mText}`, start, end };
};

const normalizeName = (value) => (typeof value === "string" ? value.trim() : "");
const normalizeOptionalText = (value, maxLength, fieldName) => {
  if (value === undefined || value === null || value === "") {
    return { value: null };
  }
  if (typeof value !== "string") {
    return { error: `${fieldName} must be a string` };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { value: null };
  }
  if (trimmed.length > maxLength) {
    return { error: `${fieldName} must be at most ${maxLength} characters` };
  }
  return { value: trimmed };
};

const parsePagination = (query) => {
  let limit = DEFAULT_LIMIT;
  let offset = 0;

  if (query.limit !== undefined) {
    if (typeof query.limit !== "string" || !/^\d+$/.test(query.limit)) {
      return { error: "limit must be a non-negative integer" };
    }
    limit = Number(query.limit);
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > MAX_LIMIT) {
      return { error: `limit must be between 0 and ${MAX_LIMIT}` };
    }
  }

  if (query.offset !== undefined) {
    if (typeof query.offset !== "string" || !/^\d+$/.test(query.offset)) {
      return { error: "offset must be a non-negative integer" };
    }
    offset = Number(query.offset);
    if (!Number.isSafeInteger(offset) || offset < 0) {
      return { error: "offset must be a non-negative integer" };
    }
  }

  return { limit, offset };
};

const getAuthUserId = (req) => parsePositiveId(req.user && req.user.id);

const isDuplicateCategoryError = (error) =>
  error && error.code === "ER_DUP_ENTRY" && String(error.sqlMessage || error.message || "").includes("uniq_personal_categories_user_type_name");

export const getPersonalCategories = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    let type;
    if (req.query.type !== undefined) {
      type = parseType(req.query.type);
      if (!type) {
        return res.status(400).json({ message: "Type must be income or expense" });
      }
    }

    const svc = deps.listCategories || listCategories;
    const categories = await svc({ userId, type }, deps);
    return res.status(200).json({ categories });
  } catch (error) {
    return next(error);
  }
};

export const createPersonalCategory = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ message: "Request body is required" });
    }

    const name = normalizeName(req.body.name);
    const type = parseType(req.body.type);

    if (!name) {
      return res.status(400).json({ message: "Category name is required" });
    }
    if (name.length > MAX_NAME_LENGTH) {
      return res.status(400).json({ message: `Category name must be at most ${MAX_NAME_LENGTH} characters` });
    }
    if (!type) {
      return res.status(400).json({ message: "Type must be income or expense" });
    }

    const svc = deps.createCategory || createCategory;
    const category = await svc({ userId, name, type }, deps);
    return res.status(201).json({ message: "Category created successfully", category });
  } catch (error) {
    if (isDuplicateCategoryError(error)) {
      return res.status(409).json({ message: "Category already exists for this type" });
    }
    return next(error);
  }
};

export const updatePersonalCategory = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    const categoryId = parsePositiveId(req.params.id);
    if (categoryId === null) {
      return res.status(404).json({ message: "Category not found" });
    }
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ message: "Request body is required" });
    }

    const name = normalizeName(req.body.name);
    if (!name) {
      return res.status(400).json({ message: "Category name is required" });
    }
    if (name.length > MAX_NAME_LENGTH) {
      return res.status(400).json({ message: `Category name must be at most ${MAX_NAME_LENGTH} characters` });
    }

    const svc = deps.renameCategory || renameCategory;
    const category = await svc({ userId, categoryId, name }, deps);
    if (!category) {
      return res.status(404).json({ message: "Category not found" });
    }
    return res.status(200).json({ message: "Category updated successfully", category });
  } catch (error) {
    if (isDuplicateCategoryError(error)) {
      return res.status(409).json({ message: "Category already exists for this type" });
    }
    return next(error);
  }
};

export const deletePersonalCategory = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    const categoryId = parsePositiveId(req.params.id);
    if (categoryId === null) {
      return res.status(404).json({ message: "Category not found" });
    }

    const svc = deps.deleteCategoryAndDetachTransactions || deleteCategoryAndDetachTransactions;
    const result = await svc({ userId, categoryId }, deps);
    if (!result.deleted) {
      return res.status(404).json({ message: "Category not found" });
    }
    return res.status(200).json({ message: "Category deleted successfully" });
  } catch (error) {
    return next(error);
  }
};

const validateTransactionPayload = (body) => {
  if (!isPlainObject(body)) {
    return { error: "Request body is required" };
  }

  const type = parseType(body.type);
  if (!type) {
    return { error: "Type must be income or expense" };
  }

  let categoryId = null;
  if (body.categoryId !== undefined && body.categoryId !== null && body.categoryId !== "") {
    categoryId = parsePositiveId(body.categoryId);
    if (categoryId === null) {
      return { error: "categoryId must be a valid positive integer" };
    }
  }

  const amountPaise = parseAmountPaise(body.amountPaise);
  if (amountPaise === null) {
    return { error: "amountPaise must be a positive integer paise value within safe limits" };
  }

  const transactionDate = parseDateString(body.transactionDate);
  if (!transactionDate) {
    return { error: "transactionDate must be a valid date in YYYY-MM-DD format" };
  }

  const descriptionResult = normalizeOptionalText(body.description, MAX_DESCRIPTION_LENGTH, "description");
  if (descriptionResult.error) return { error: descriptionResult.error };

  const noteResult = normalizeOptionalText(body.note, MAX_NOTE_LENGTH, "note");
  if (noteResult.error) return { error: noteResult.error };

  const paymentMethodResult = parsePaymentMethod(body.paymentMethod);
  if (paymentMethodResult.error) return { error: paymentMethodResult.error };

  return {
    value: {
      type,
      categoryId,
      amountPaise,
      transactionDate,
      description: descriptionResult.value,
      note: noteResult.value,
      paymentMethod: paymentMethodResult.value,
    },
  };
};

export const createPersonalTransaction = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const parsed = validateTransactionPayload(req.body);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }
    const payload = parsed.value;

    const findCategory = deps.getCategoryById || getCategoryById;
    if (payload.categoryId !== null) {
      const category = await findCategory({ userId, categoryId: payload.categoryId, type: payload.type }, deps);
      if (!category) {
        return res.status(400).json({ message: "Category not found for this user and type" });
      }
    }

    const svc = deps.createTransaction || createTransaction;
    const transaction = await svc({ userId, ...payload }, deps);
    return res.status(201).json({ message: "Transaction created successfully", transaction });
  } catch (error) {
    return next(error);
  }
};

export const updatePersonalTransaction = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    const transactionId = parsePositiveId(req.params.id);
    if (transactionId === null) {
      return res.status(404).json({ message: "Transaction not found" });
    }

    const parsed = validateTransactionPayload(req.body);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }
    const payload = parsed.value;

    const findCategory = deps.getCategoryById || getCategoryById;
    if (payload.categoryId !== null) {
      const category = await findCategory({ userId, categoryId: payload.categoryId, type: payload.type }, deps);
      if (!category) {
        return res.status(400).json({ message: "Category not found for this user and type" });
      }
    }

    const svc = deps.updateTransaction || updateTransaction;
    const transaction = await svc({ userId, transactionId, ...payload }, deps);
    if (!transaction) {
      return res.status(404).json({ message: "Transaction not found" });
    }
    return res.status(200).json({ message: "Transaction updated successfully", transaction });
  } catch (error) {
    return next(error);
  }
};

export const deletePersonalTransaction = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    const transactionId = parsePositiveId(req.params.id);
    if (transactionId === null) {
      return res.status(404).json({ message: "Transaction not found" });
    }

    const svc = deps.deleteTransaction || deleteTransaction;
    const result = await svc({ userId, transactionId }, deps);
    if (!result.deleted) {
      return res.status(404).json({ message: "Transaction not found" });
    }
    return res.status(200).json({ message: "Transaction deleted successfully" });
  } catch (error) {
    return next(error);
  }
};

export const getPersonalTransactions = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    let type;
    if (req.query.type !== undefined) {
      type = parseType(req.query.type);
      if (!type) {
        return res.status(400).json({ message: "Type must be income or expense" });
      }
    }

    let monthRange = null;
    if (req.query.month !== undefined) {
      monthRange = parseMonth(req.query.month);
      if (!monthRange) {
        return res.status(400).json({ message: "month must be in YYYY-MM format" });
      }
    }

    let categoryId;
    if (req.query.categoryId !== undefined) {
      categoryId = parsePositiveId(req.query.categoryId);
      if (categoryId === null) {
        return res.status(400).json({ message: "categoryId must be a valid positive integer" });
      }
    }

    const paging = parsePagination(req.query);
    if (paging.error) {
      return res.status(400).json({ message: paging.error });
    }

    const svc = deps.listTransactions || listTransactions;
    const transactions = await svc({
      userId,
      type,
      monthStart: monthRange ? monthRange.start : null,
      monthEnd: monthRange ? monthRange.end : null,
      categoryId,
      limit: paging.limit,
      offset: paging.offset,
    }, deps);

    return res.status(200).json({
      transactions,
      pagination: { limit: paging.limit, offset: paging.offset, count: transactions.length },
    });
  } catch (error) {
    return next(error);
  }
};

export const getPersonalTransaction = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    const transactionId = parsePositiveId(req.params.id);
    if (transactionId === null) {
      return res.status(404).json({ message: "Transaction not found" });
    }

    const svc = deps.getTransactionById || getTransactionById;
    const transaction = await svc({ userId, transactionId }, deps);
    if (!transaction) {
      return res.status(404).json({ message: "Transaction not found" });
    }
    return res.status(200).json({ transaction });
  } catch (error) {
    return next(error);
  }
};

export const getPersonalSummary = async (req, res, next, deps = {}) => {
  try {
    const userId = getAuthUserId(req);
    if (userId === null) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const monthValue = req.query.month;
    const monthRange = parseMonth(typeof monthValue === "string" ? monthValue : "");
    if (!monthRange) {
      return res.status(400).json({ message: "month query parameter is required in YYYY-MM format" });
    }

    const svc = deps.getSummary || getSummary;
    const summary = await svc({
      userId,
      monthStart: monthRange.start,
      monthEnd: monthRange.end,
      recentLimit: DEFAULT_RECENT_LIMIT,
    }, deps);

    return res.status(200).json({
      month: monthRange.month,
      ...summary,
    });
  } catch (error) {
    return next(error);
  }
};
