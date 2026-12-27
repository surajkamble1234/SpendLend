import express from "express";
import {
  getGroupExpenseReport,
  getPersonalFinanceReport,
  getMonthlySummaryReport,
  getCategorySpendingSummary,
  getGroupMemberExpenseBreakdown,
  getAllGroupsExpenseSummary,
} from "../controllers/reportsController.js";
import { authMiddleware } from "../middlewares/authMiddleware.js";
import { requireGroupMember } from "../middlewares/groupAuthMiddleware.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/groups/:id/expenses", requireGroupMember, getGroupExpenseReport);
router.get("/personal/finance", getPersonalFinanceReport);
router.get("/personal/finance/monthly-summary", getMonthlySummaryReport);
router.get("/personal/categories/spending", getCategorySpendingSummary);
router.get("/groups/:id/member-breakdown/:userId", requireGroupMember, getGroupMemberExpenseBreakdown);
router.get("/personal/groups/summary", getAllGroupsExpenseSummary);

export default router;