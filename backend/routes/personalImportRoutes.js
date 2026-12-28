import express from "express";
import { authMiddleware } from "../middlewares/authMiddleware.js";
import { csvUploadMiddleware } from "../middlewares/csvUploadMiddleware.js";
import { importRateLimiter } from "../middlewares/rateLimitMiddleware.js";
import { previewImport, confirmImport } from "../controllers/personalImportController.js";

const router = express.Router();

// All import routes require authentication.
router.use(authMiddleware);
router.use(importRateLimiter);

// POST /api/personal/import/preview
// Upload a CSV bank statement and receive a parsed preview.
// No database writes occur in this endpoint.
router.post("/import/preview", csvUploadMiddleware, previewImport);

// POST /api/personal/import/confirm
// Confirm and save imported transactions.
// Revalidates, checks duplicates, and inserts only eligible transactions
// within a MySQL transaction. No client-provided user ID is trusted.
router.post("/import/confirm", confirmImport);

export default router;
