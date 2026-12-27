import express from "express";
import { authMiddleware } from "../middlewares/authMiddleware.js";
import {
  getPersonalCategories,
  createPersonalCategory,
  updatePersonalCategory,
  deletePersonalCategory,
  getPersonalTransactions,
  getPersonalTransaction,
  createPersonalTransaction,
  updatePersonalTransaction,
  deletePersonalTransaction,
  getPersonalSummary,
} from "../controllers/personalController.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/categories", getPersonalCategories);
router.post("/categories", createPersonalCategory);
router.put("/categories/:id", updatePersonalCategory);
router.delete("/categories/:id", deletePersonalCategory);

router.get("/transactions", getPersonalTransactions);
router.get("/transactions/:id", getPersonalTransaction);
router.post("/transactions", createPersonalTransaction);
router.put("/transactions/:id", updatePersonalTransaction);
router.delete("/transactions/:id", deletePersonalTransaction);

router.get("/summary", getPersonalSummary);

export default router;
