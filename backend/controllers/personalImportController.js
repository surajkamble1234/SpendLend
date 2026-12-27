import { parseCsv } from "../utils/csvParser.js";
import { parseXLSXBuffer } from "../utils/xlsxParser.js";
import { parsePDFBuffer } from "../utils/pdfParser.js";

// Controller loaded - PDF parsing uses direct parsePDFBuffer invocation

const MAX_PREVIEW_ROWS = 1000;

const normalizeDescription = (desc) => {
  if (typeof desc !== "string") return "";
  return desc.trim().toLowerCase();
};

export const previewImport = async (req, res, next) => {
  try {
    // The authenticated user is attached by authMiddleware.
    const userId = req.user && req.user.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "UNAUTHENTICATED",
        message: "Authentication is required.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "MISSING_FILE",
        message: "No file was uploaded.",
      });
    }

    if (!req.file.buffer) {
      return res.status(400).json({
        success: false,
        error: "UPLOAD_BUFFER_EMPTY",
        message: "Upload buffer is empty or missing.",
      });
    }

    const buffer = req.file.buffer;

    // Step 1: Detect file format from buffer signature.
    let fileType = detectFileType(buffer);

    // Fall back to file metadata (mimetype/extension) when buffer signature
    // detection is inconclusive. This handles empty CSVs and CSVs whose first
    // line does not match the header heuristic.
    if (fileType === null && req.file) {
      const mime = (req.file.mimetype || "").toLowerCase();
      const name = (req.file.originalname || "").toLowerCase();
      if (
        mime === "text/csv" ||
        mime === "application/csv" ||
        mime === "text/plain" ||
        name.endsWith(".csv")
      ) {
        fileType = "csv";
      } else if (mime.includes("pdf") || name.endsWith(".pdf")) {
        fileType = "pdf";
      } else if (
        mime.includes("vnd.openxmlformats") ||
        name.endsWith(".xlsx")
      ) {
        fileType = "xlsx";
      } else if (mime.includes("vnd.ms-excel") || name.endsWith(".xls")) {
        fileType = "xls";
      }
    }

    let result;
    let format = "csv";

    switch (fileType) {
      case "csv":
        format = "csv";
        const csvString = buffer.toString("utf8");
        result = parseCsv(csvString);
        break;

      case "xlsx":
        format = "xlsx";
        result = parseXLSXBuffer(buffer);
        break;

      case "xls":
        format = "xls";
        const { parseXLS } = await import("../utils/xlsxParser.js");
        result = parseXLS(buffer);
        break;

      case "pdf":
        format = "pdf";
        result = await parsePDFBuffer(buffer);
        break;

      default:
        return res.status(400).json({
          success: false,
          error: "UNSUPPORTED_FORMAT",
          message: "Unsupported file format. Use CSV, XLS, XLSX, or PDF.",
        });
    }

    // Step 2: Ensure result has expected shape.
    if (!result) {
      result = { rows: [], errors: ["PARSE_ERROR"], warnings: [] };
    }
    if (!Array.isArray(result.errors)) result.errors = [result.errors || "PARSE_ERROR"];
    if (!Array.isArray(result.warnings)) result.warnings = result.warnings || [];
    if (!Array.isArray(result.rows)) result.rows = result.rows || [];

    // Step 3: Separate valid and invalid rows.
    const validRows = result.rows.filter((row) => row.errors.length === 0);
    const invalidRows = result.rows.filter((row) => row.errors.length > 0);

    // Step 3.5: Build intra-file duplicate detection map (tracking seen keys as we process)
    const fileSeenSoFar = new Map(); // key → Set of normalized descriptions seen so far in this file

    // Step 4: Cap the number of rows returned in the preview payload.
    const previewRows = result.rows.slice(0, MAX_PREVIEW_ROWS);
    const truncated = result.rows.length > MAX_PREVIEW_ROWS;

    // Step 5: Fetch existing transactions for this user for duplicate detection.
    let existingTransactions = [];
    try {
      const dbMod = await import("../config/db.js");
      const db = dbMod.default;
      const [dbRows] = await db.execute(
        `SELECT id, type, amount_paise, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date, description
         FROM personal_transactions
         WHERE user_id = ?`,
        [userId]
      );
      existingTransactions = dbRows.map(
        (r) => ({
          type: r.type,
          amountPaise: Number(r.amount_paise),
          transactionDate: r.transaction_date,
          description: r.description ?? "",
        })
      );
    } catch (dbError) {
      console.error(
        "Database error during duplicate check:",
        dbError.message
      );
    }

    // Step 6: Build a lookup map keyed by "date|amount|type", containing sets of normalized descriptions.
    const existingMap = new Map();
    existingTransactions.forEach((tx) => {
      const key = `${tx.transactionDate}|${tx.amountPaise}|${tx.type}`;
      const normDesc = normalizeDescription(tx.description);
      if (!existingMap.has(key)) {
        existingMap.set(key, new Set());
      }
      existingMap.get(key).add(normDesc);
    });

    // Determine duplicate status for each valid imported row.
    // Checks intra-file duplicates first, then existing database transactions.
    const statusForRow = (row) => {
      const { date, amountPaise, type } = row;

      // Rule 3: amount and date alone must never automatically classify as duplicate.
      if (!date || amountPaise === null) {
        return "not_checked";
      }

      const normDesc = normalizeDescription(row.description);
      const key = `${date}|${amountPaise}|${type}`;

      // Step 5: Check for duplicates within the uploaded statement itself
      const fileDescSet = fileSeenSoFar.get(key);
      if (fileDescSet) {
        if (fileDescSet.has(normDesc)) {
          return "duplicate"; // Same date+amount+type+description already seen in this file
        } else {
          return "possible_duplicate"; // Same date+amount+type but different description in this file
        }
      }

      // Check against existing database transactions
      const existingDescSet = existingMap.get(key);
      if (existingDescSet) {
        // Exact match on date + amount + type + normalized description → duplicate
        if (existingDescSet.has(normDesc)) {
          return "duplicate";
        } else {
          // Same date + amount + type but different description → possible_duplicate
          return "possible_duplicate";
        }
      }

      // No existing transaction with same date + amount + type → new
      return "new";
    };

    // Step 7: Prepare preview rows.
    const validPreview = previewRows.filter((row) => row.errors.length === 0);
    const invalidPreview = previewRows.filter((row) => row.errors.length > 0);

    const transactionsWithStatus = validPreview.map((row) => {
      const status = statusForRow(row);

      // Track this row in fileSeenSoFar for subsequent intra-file duplicate checks
      if (row.date && row.amountPaise !== null) {
        const trackKey = `${row.date}|${row.amountPaise}|${row.type}`;
        const trackDesc = normalizeDescription(row.description);
        if (!fileSeenSoFar.has(trackKey)) {
          fileSeenSoFar.set(trackKey, new Set());
        }
        fileSeenSoFar.get(trackKey).add(trackDesc);
      }

      const previewRow = {
        rowNumber: row.rowNumber,
        date: row.date,
        description: row.description,
        amountPaise: row.amountPaise,
        type: row.type,
        balancePaise: row.balancePaise,
        bankReference: row.bankReference,
        warnings: row.warnings,
        duplicateStatus: status,
      };

      if (row.confidence !== undefined) {
        previewRow.confidence = row.confidence;
      }
      if (row.source !== undefined) {
        previewRow.source = row.source;
      }
      if (row.pageNumber !== undefined) {
        previewRow.pageNumber = row.pageNumber;
      }

      return previewRow;
    });

    const invalidErrors = invalidPreview.map((row) => ({
      rowNumber: row.rowNumber,
      errors: row.errors,
    }));

    // Step 8: Return response with format identification.
    return res.status(200).json({
      success: true,
      data: {
        totalRows: result.rows.length,
        validRows: validRows.length,
        invalidRows: invalidRows.length,
        truncated,
        format,
        transactions: transactionsWithStatus,
        errors: invalidErrors,
        parseErrors: result.errors,
        parseWarnings: result.warnings,
      },
    });
  } catch (error) {
    // Never expose stack traces or server internals.
    // Do not log sensitive file contents.
    next(error);
  }
};

/**
 * Confirm and save imported transactions.
 * Revalidates each transaction, checks duplicates against the database,
 * and inserts only eligible transactions within a MySQL transaction.
 * No client-provided user ID is trusted; ownership comes from authMiddleware.
 */
export const confirmImport = async (req, res, next) => {
  try {
    // User ownership comes exclusively from authenticated server-side identity.
    const userId = req.user && req.user.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: "UNAUTHENTICATED",
        message: "Authentication is required.",
      });
    }

    if (!req.body || !Array.isArray(req.body.transactions)) {
      return res.status(400).json({
        success: false,
        error: "INVALID_REQUEST",
        message: "Request body must contain a transactions array.",
      });
    }

    const incoming = req.body.transactions;
    if (incoming.length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          imported: 0,
          skipped: 0,
          duplicates: 0,
          details: [],
        },
      });
    }

    const dbMod = await import("../config/db.js");
    const db = dbMod.default;

    const connection = await db.getConnection();
    let transactionStarted = false;

    try {
      await connection.beginTransaction();
      transactionStarted = true;

      const details = [];
      let imported = 0;
      let skipped = 0;
      let duplicates = 0;

      // Fetch existing transactions for this user within the transaction.
      const [existingRows] = await connection.execute(
        `SELECT type, amount_paise, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date, description
         FROM personal_transactions
         WHERE user_id = ?`,
        [userId]
      );

      const existingMap = new Map();
      existingRows.forEach((r) => {
        const key = `${r.transaction_date}|${Number(r.amount_paise)}|${r.type}`;
        const normDesc = normalizeDescription(r.description ?? "");
        if (!existingMap.has(key)) {
          existingMap.set(key, new Set());
        }
        existingMap.get(key).add(normDesc);
      });

      // Track duplicates within this confirmation batch.
      const batchSeen = new Map();

      for (const tx of incoming) {
        const detail = {
          date: tx.date,
          description: tx.description,
          amountPaise: tx.amountPaise,
          type: tx.type,
          status: null,
        };

        // Revalidate required fields.
        if (!tx.date || !/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
          detail.status = "skipped";
          detail.reason = "INVALID_DATE";
          skipped++;
          details.push(detail);
          continue;
        }

        if (tx.amountPaise === null || tx.amountPaise === undefined || tx.amountPaise <= 0) {
          detail.status = "skipped";
          detail.reason = "INVALID_AMOUNT";
          skipped++;
          details.push(detail);
          continue;
        }

        if (tx.type !== "income" && tx.type !== "expense") {
          detail.status = "skipped";
          detail.reason = "INVALID_TYPE";
          skipped++;
          details.push(detail);
          continue;
        }

        if (!tx.description || typeof tx.description !== "string") {
          detail.status = "skipped";
          detail.reason = "MISSING_DESCRIPTION";
          skipped++;
          details.push(detail);
          continue;
        }

        const amountPaise = Number(tx.amountPaise);
        const normDesc = normalizeDescription(tx.description);
        const key = `${tx.date}|${amountPaise}|${tx.type}`;

        // Check duplicates within this confirmation batch.
        const batchDescSet = batchSeen.get(key);
        if (batchDescSet) {
          if (batchDescSet.has(normDesc)) {
            detail.status = "duplicate";
            detail.reason = "DUPLICATE_WITHIN_BATCH";
            duplicates++;
            details.push(detail);
            continue;
          } else {
            detail.status = "skipped";
            detail.reason = "POSSIBLE_DUPLICATE_WITHIN_BATCH";
            skipped++;
            details.push(detail);
            continue;
          }
        }

        // Check duplicates against existing database transactions.
        const existingDescSet = existingMap.get(key);
        if (existingDescSet) {
          if (existingDescSet.has(normDesc)) {
            detail.status = "duplicate";
            detail.reason = "DUPLICATE_EXISTING";
            duplicates++;
            details.push(detail);
            continue;
          } else {
            detail.status = "skipped";
            detail.reason = "POSSIBLE_DUPLICATE_EXISTING";
            skipped++;
            details.push(detail);
            continue;
          }
        }

        // Insert the transaction.
        const categoryId = tx.categoryId && Number.isSafeInteger(Number(tx.categoryId))
          ? Number(tx.categoryId)
          : null;
        const paymentMethod = tx.paymentMethod || null;
        const note = tx.note || tx.bankReference || null;

        try {
          const [result] = await connection.execute(
            `
              INSERT INTO personal_transactions (
                user_id, category_id, type, amount_paise, transaction_date, description, payment_method, note
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `,
            [userId, categoryId, tx.type, String(amountPaise), tx.date, tx.description.trim(), paymentMethod, note]
          );

          // Track in batchSeen to prevent duplicates within this batch.
          if (!batchSeen.has(key)) {
            batchSeen.set(key, new Set());
          }
          batchSeen.get(key).add(normDesc);

          // Also track in existingMap to prevent duplicates against later rows in this batch.
          if (!existingMap.has(key)) {
            existingMap.set(key, new Set());
          }
          existingMap.get(key).add(normDesc);

          imported++;
          detail.status = "imported";
          detail.id = result.insertId;
        } catch (insertError) {
          detail.status = "skipped";
          detail.reason = "INSERT_FAILED";
          skipped++;
        }

        details.push(detail);
      }

      await connection.commit();
      transactionStarted = false;

      return res.status(200).json({
        success: true,
        data: {
          imported,
          skipped,
          duplicates,
          total: incoming.length,
          details,
        },
      });
    } catch (error) {
      if (transactionStarted) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Import confirmation rollback failed:", rollbackError.message);
        }
      }
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    next(error);
  }
};

/**
 * Detect file type from buffer signature.
 * Returns: "csv", "xlsx", "xls", "pdf", or null (unknown)
 */
const detectFileType = (buffer) => {
  if (buffer.length < 3) return null;

  // Check for CSV: look for header row with typical CSV column names
  // We check the first few bytes for common patterns
  const firstLine = buffer
    .toString("utf8", 0, 200)
    .split("\n")[0];

  // CSV detection: first line contains a comma and looks like a header
  if (firstLine.includes(",")) {
    const normalized = firstLine
      .toLowerCase()
      .replace(/\s+/g, " ")
      .split(",")
      .map((h) => h.trim());

    // Check if it has at least 3 comma-separated fields that look like headers
    if (normalized.length >= 3) {
      const hasDate = normalized.some(
        (h) => h.includes("date") || h.includes("txn")
      );
      const hasAmount = normalized.some(
        (h) => h.includes("amount") || h.includes("debit") || h.includes("credit")
      );

      if (hasDate && hasAmount) {
        return "csv";
      }
    }
  }

  // Check for PDF (%PDF-)
  if (buffer.toString("utf8", 0, 3) === "%PDF") return "pdf";

  // Check for ZIP / XLSX (PK signature)
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) {
    // Additional check: try to read with SheetJS to confirm XLSX
    // We do a light check - if the buffer starts with PK and hasExcel-like structure
    return "xlsx";
  }

  // Check for OLE2 / XLS (D0 CF 11 EA)
  if (
    buffer[0] === 0xD0 &&
    buffer[1] === 0xCF &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xEA
  ) {
    return "xls";
  }

  return null;
};