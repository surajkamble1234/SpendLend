import express from "express";

import {
  createGroup,
  getUserGroups,
  getGroupDetails,
  addGroupMember,
  removeGroupMember,
} from "../controllers/groupController.js";
import { getGroupBalances } from "../controllers/balanceController.js";
import { authMiddleware } from "../middlewares/authMiddleware.js";
import {
  requireGroupMember,
  requireGroupOwner,
} from "../middlewares/groupAuthMiddleware.js";
import expenseRoutes from "./expenseRoutes.js";
import paymentRoutes from "./paymentRoutes.js";

const router = express.Router();

router.use(authMiddleware);

router.post("/", createGroup);
router.get("/", getUserGroups);
router.get("/:id", requireGroupMember, getGroupDetails);
router.get("/:id/balances", requireGroupMember, getGroupBalances);
router.post("/:id/members", requireGroupOwner, addGroupMember);
router.delete(
  "/:id/members/:userId",
  requireGroupOwner,
  removeGroupMember
);
router.use("/:id/expenses", expenseRoutes);
router.use("/:id/payments", paymentRoutes);

export default router;
