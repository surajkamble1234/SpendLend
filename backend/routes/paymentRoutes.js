import express from "express";

import {
  createGroupPayment,
  getGroupPaymentHistory,
} from "../controllers/paymentController.js";
import { requireGroupMember } from "../middlewares/groupAuthMiddleware.js";

const router = express.Router({ mergeParams: true });

router.use(requireGroupMember);

router.get("/", getGroupPaymentHistory);
router.post("/", createGroupPayment);

export default router;
