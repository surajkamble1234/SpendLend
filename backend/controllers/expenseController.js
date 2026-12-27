import {
  createExpenseWithSplits,
  getExpensesByGroupId,
  getExpenseById,
  getExpenseSplitsByExpenseId,
  updateExpenseWithSplits,
  deleteExpense as deleteExpenseRecord,
} from "../models/expenseModel.js";
import { getGroupById, getGroupMembers } from "../models/groupModel.js";
import {
  parsePositiveInteger,
  parseMoneyToPaise,
  formatPaiseToAmount,
  buildEqualSplits,
  parseCustomSplits,
} from "../utils/expenseSplitCalculator.js";

const isValidDateString = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [yearText, monthText, dayText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);

  if (year < 1000) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const normalizeTitle = (value) => (typeof value === "string" ? value.trim() : "");
const normalizeCategory = (value) => (typeof value === "string" ? value.trim() : "");

const getMemberIdSet = (members) => new Set(members.map((member) => Number(member.id)));

const parseParticipantIds = (participants) => {
  if (!Array.isArray(participants) || participants.length === 0) {
    return { error: "At least one participant is required" };
  }

  const ids = [];

  for (const participant of participants) {
    const rawId =
      participant && typeof participant === "object" && "userId" in participant
        ? participant.userId
        : participant;
    const userId = parsePositiveInteger(rawId);

    if (userId === null) {
      return { error: "Each participant must have a valid user id" };
    }

    ids.push(userId);
  }

  const uniqueIds = new Set(ids);
  if (uniqueIds.size !== ids.length) {
    return { error: "Participants must not contain duplicates" };
  }

  return { participantIds: ids };
};

const isExpenseSplitDuplicateError = (error) => {
  if (!error || error.code !== "ER_DUP_ENTRY") {
    return false;
  }

  const constraint = error.constraint ? String(error.constraint) : "";
  const sqlMessage = error.sqlMessage ? String(error.sqlMessage) : "";

  return (
    constraint.includes("uniq_expense_split_user") ||
    sqlMessage.includes("uniq_expense_split_user")
  );
};

const validateAndBuildExpensePayload = async (req, groupId) => {
  const title = normalizeTitle(req.body.title);
  const descriptionRaw = req.body.description;
  const descriptionIsInvalid =
    descriptionRaw !== undefined && descriptionRaw !== null && typeof descriptionRaw !== "string";
  const description = typeof descriptionRaw === "string" ? descriptionRaw.trim() : "";
  const category = normalizeCategory(req.body.category);
  const expenseDate = typeof req.body.expenseDate === "string" ? req.body.expenseDate.trim() : "";
  const splitMethod = typeof req.body.splitMethod === "string" ? req.body.splitMethod.trim().toLowerCase() : "";
  const paidByUserId = parsePositiveInteger(req.body.paidByUserId);
  const totalPaise = parseMoneyToPaise(req.body.amount);

  if (!title) {
    return { status: 400, message: "Expense title is required" };
  }
  if (title.length > 150) {
    return { status: 400, message: "Expense title must be at most 150 characters" };
  }
  if (descriptionIsInvalid) {
    return { status: 400, message: "Description must be a string" };
  }
  if (description.length > 255) {
    return { status: 400, message: "Description must be at most 255 characters" };
  }
  if (totalPaise === null) {
    return { status: 400, message: "Amount must be greater than 0 and have at most 2 decimal places" };
  }
  if (totalPaise > 9999999999) {
    return { status: 400, message: "Amount is too large" };
  }
  if (!category) {
    return { status: 400, message: "Category is required" };
  }
  if (category.length > 50) {
    return { status: 400, message: "Category must be at most 50 characters" };
  }
  if (!isValidDateString(expenseDate)) {
    return { status: 400, message: "A valid expense date is required (YYYY-MM-DD)" };
  }
  if (paidByUserId === null) {
    return { status: 400, message: "A valid payer is required" };
  }
  if (splitMethod !== "equal" && splitMethod !== "custom") {
    return { status: 400, message: "Split method must be equal or custom" };
  }

  const participantsResult = parseParticipantIds(req.body.participants);
  if (participantsResult.error) {
    return { status: 400, message: participantsResult.error };
  }

  const membershipUserIds = [
    ...new Set([paidByUserId, ...participantsResult.participantIds]),
  ].sort((a, b) => a - b);

  const members = await getGroupMembers(groupId);
  const memberIdSet = getMemberIdSet(members);

  if (!memberIdSet.has(paidByUserId)) {
    return { status: 400, message: "Payer must be a current group member" };
  }

  for (const participantId of participantsResult.participantIds) {
    if (!memberIdSet.has(participantId)) {
      return { status: 400, message: "All participants must be current group members" };
    }
  }

  let splitsResult;
  if (splitMethod === "equal") {
    splitsResult = buildEqualSplits(participantsResult.participantIds, totalPaise);
  } else {
    splitsResult = parseCustomSplits(req.body.customSplits, participantsResult.participantIds, totalPaise);
  }

  if (splitsResult.error) {
    return { status: 400, message: splitsResult.error };
  }

  return {
    expenseData: {
      groupId,
      paidByUserId,
      createdByUserId: req.user.id,
      title,
      description: description || null,
      amount: formatPaiseToAmount(totalPaise),
      category,
      expenseDate,
      splitMethod,
    },
    splits: splitsResult.splits.map((split) => ({
      userId: split.userId,
      shareAmount: split.shareAmount,
    })),
    membershipUserIds,
  };
};

const ensureGroupExists = async (groupId) => {
  const group = await getGroupById(groupId);
  return group || null;
};

const getAuthorizedExpense = async (req, res) => {
  const groupId = parsePositiveInteger(req.params.id);
  const expenseId = parsePositiveInteger(req.params.expenseId);

  if (groupId === null || expenseId === null) {
    res.status(400).json({ message: "Valid group and expense ids are required" });
    return null;
  }

  const expense = await getExpenseById(groupId, expenseId);
  if (!expense) {
    res.status(404).json({ message: "Expense not found" });
    return null;
  }

  const isCreator = Number(expense.created_by_user_id) === Number(req.user.id);
  const isOwner = req.groupRole === "owner";

  if (!isCreator && !isOwner) {
    res.status(403).json({ message: "Only the expense creator or group owner can modify this expense" });
    return null;
  }

  return { groupId, expenseId, expense };
};

export const createExpense = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    if (groupId === null) {
      return res.status(400).json({ message: "A valid group id is required" });
    }

    const group = await ensureGroupExists(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const payload = await validateAndBuildExpensePayload(req, groupId);
    if (payload.message) {
      return res.status(payload.status).json({ message: payload.message });
    }

    const result = await createExpenseWithSplits(
      payload.expenseData,
      payload.splits,
      payload.membershipUserIds
    );
    const expense = await getExpenseById(groupId, result.id);
    const splits = await getExpenseSplitsByExpenseId(groupId, result.id);

    return res.status(201).json({
      message: "Expense created successfully",
      expense,
      splits,
    });
  } catch (error) {
    if (isExpenseSplitDuplicateError(error)) {
      return res.status(409).json({
        message: "Expense split conflict. Please review the participant list and try again.",
      });
    }
    return next(error);
  }
};

export const getGroupExpenses = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    if (groupId === null) {
      return res.status(400).json({ message: "A valid group id is required" });
    }

    const group = await ensureGroupExists(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const expenses = await getExpensesByGroupId(groupId);
    return res.status(200).json({ expenses });
  } catch (error) {
    return next(error);
  }
};

export const getExpenseDetails = async (req, res, next) => {
  try {
    const groupId = parsePositiveInteger(req.params.id);
    const expenseId = parsePositiveInteger(req.params.expenseId);

    if (groupId === null || expenseId === null) {
      return res.status(400).json({ message: "Valid group and expense ids are required" });
    }

    const group = await ensureGroupExists(groupId);
    if (!group) {
      return res.status(404).json({ message: "Group not found" });
    }

    const expense = await getExpenseById(groupId, expenseId);
    if (!expense) {
      return res.status(404).json({ message: "Expense not found" });
    }

    const splits = await getExpenseSplitsByExpenseId(groupId, expenseId);
    return res.status(200).json({ expense, splits });
  } catch (error) {
    return next(error);
  }
};

export const updateExpense = async (req, res, next) => {
  try {
    const authorized = await getAuthorizedExpense(req, res);
    if (!authorized) {
      return undefined;
    }

    const payload = await validateAndBuildExpensePayload(req, authorized.groupId);
    if (payload.message) {
      return res.status(payload.status).json({ message: payload.message });
    }

    const result = await updateExpenseWithSplits(
      authorized.expenseId,
      authorized.groupId,
      payload.expenseData,
      payload.splits,
      payload.membershipUserIds
    );

    if (!result.updated) {
      return res.status(404).json({ message: "Expense not found" });
    }

    const expense = await getExpenseById(authorized.groupId, authorized.expenseId);
    const splits = await getExpenseSplitsByExpenseId(
      authorized.groupId,
      authorized.expenseId
    );

    return res.status(200).json({
      message: "Expense updated successfully",
      expense,
      splits,
    });
  } catch (error) {
    if (isExpenseSplitDuplicateError(error)) {
      return res.status(409).json({
        message: "Expense split conflict. Please review the participant list and try again.",
      });
    }
    return next(error);
  }
};

export const deleteExpense = async (req, res, next) => {
  try {
    const authorized = await getAuthorizedExpense(req, res);
    if (!authorized) {
      return undefined;
    }

    const result = await deleteExpenseRecord(authorized.groupId, authorized.expenseId);
    if (!result.deleted) {
      return res.status(404).json({ message: "Expense not found" });
    }

    return res.status(200).json({ message: "Expense deleted successfully" });
  } catch (error) {
    return next(error);
  }
};
