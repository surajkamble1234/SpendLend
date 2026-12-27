import express from "express";
import { requireGroupMember } from "../middlewares/groupAuthMiddleware.js";
import {
  createExpense,
  getGroupExpenses,
  getExpenseDetails,
  updateExpense,
  deleteExpense,
} from "../controllers/expenseController.js";

const router = express.Router({ mergeParams: true });

router.use(requireGroupMember);

router.post("/", createExpense);
router.get("/", getGroupExpenses);
router.get("/:expenseId", getExpenseDetails);
router.put("/:expenseId", updateExpense);
router.delete("/:expenseId", deleteExpense);

export default router;
