// PDF parser using the existing pdf-parser v1.0.5 dependency
// Parses text-based (non-scanned) PDFs and extracts transaction data

import {
  parseDateValue,
  parseAmountValue,
  isAmountText,
  extractReferenceFromText,
} from "./transactionExtractor.js";
import { renderPDFPages, getPDFPageTextInfo } from "./pdfRenderer.js";
import { getTesseractInfo, runOCRImage } from "./ocrEngine.js";

// Use dynamic import for pdf-parser module (CJS -> ESM interop)
const pdf2json = async (buffer) => {
  const mod = await import("../node_modules/pdf-parser/index.js");
  return mod.pdf2json;
};

// Constants
const MAX_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB (same as multer limit)
const MAX_PAGES = 50;
const MAX_TEXT_ITEMS_PER_PAGE = 500;

const OCR_DEFAULT_LANGUAGE = "eng";
const OCR_DEFAULT_TIMEOUT_MS = 30000;
const OCR_RENDER_SCALE = 2;
const OCR_MIN_CONFIDENCE = 0.8;
const OCR_ITEM_FONT_SIZE = 11;

const HEADER_ALIASES = {
  date: ["date", "transaction date", "txn date", "transaction_date"],
  description: ["description", "narration", "particulars", "remarks"],
  debit: ["debit", "withdrawal", "dr"],
  credit: ["credit", "deposit", "cr"],
  amount: ["amount", "transaction amount"],
  balance: ["balance", "closing balance"],
  reference: ["reference", "reference number", "transaction id", "upi reference"],
};

const CANONICAL_FIELDS = Object.keys(HEADER_ALIASES);

const normalizeHeader = (header) => {
  if (typeof header !== "string") return "";
  return header.trim().toLowerCase().replace(/\s+/g, " ");
};

const buildHeaderMap = (headers) => {
  const normalizedHeaders = headers.map((h) => normalizeHeader(h));
  const headerMap = {};

  for (const canonical of CANONICAL_FIELDS) {
    const aliases = HEADER_ALIASES[canonical];
    const matchedIndices = [];

    for (let i = 0; i < normalizedHeaders.length; i++) {
      if (aliases.includes(normalizedHeaders[i])) {
        matchedIndices.push(i);
      }
    }

    if (matchedIndices.length > 1) {
      headerMap[canonical] = "DUPLICATE";
    } else if (matchedIndices.length === 1) {
      headerMap[canonical] = matchedIndices[0];
    }
  }

  return headerMap;
};

const hasRequiredHeaders = (headerMap) => {
  return (
    headerMap.date !== undefined &&
    headerMap.date !== "DUPLICATE" &&
    (headerMap.amount !== undefined ||
      (headerMap.debit !== undefined && headerMap.credit !== undefined))
  );
};

const getRowValue = (row, headerMap, field) => {
  const index = headerMap[field];
  if (index === undefined || index === null) return undefined;
  return row[index];
};

const normalizeTransaction = (row, headerMap) => {
  const errors = [];
  const warnings = [];

  const dateResult = parseDateValue(getRowValue(row, headerMap, "date"));
  if (dateResult.error) errors.push(dateResult.error);

  let amountPaise = null;
  let type = null;
  let balancePaise = null;

  if (headerMap.amount !== undefined) {
    const amountResult = parseAmountValue(getRowValue(row, headerMap, "amount"));
    if (amountResult.error) {
      errors.push(amountResult.error);
    } else {
      amountPaise = amountResult.paise;
      type = amountResult.type;
    }
  } else if (headerMap.debit !== undefined && headerMap.credit !== undefined) {
    const debitValue = getRowValue(row, headerMap, "debit");
    const creditValue = getRowValue(row, headerMap, "credit");

    const debitEmpty =
      debitValue === undefined ||
      debitValue === null ||
      String(debitValue).trim() === "";

    const creditEmpty =
      creditValue === undefined ||
      creditValue === null ||
      String(creditValue).trim() === "";

    if (debitEmpty && creditEmpty) {
      errors.push("MISSING_AMOUNT");
    } else if (!debitEmpty && !creditEmpty) {
      errors.push("INVALID_DEBIT_CREDIT");
    } else if (!debitEmpty) {
      const debitResult = parseAmountValue(debitValue);
      if (debitResult.error) {
        errors.push(debitResult.error);
      } else {
        amountPaise = debitResult.paise;
        type = "expense";
      }
    } else {
      const creditResult = parseAmountValue(creditValue);
      if (creditResult.error) {
        errors.push(creditResult.error);
      } else {
        amountPaise = creditResult.paise;
        type = "income";
      }
    }
  }

  if (headerMap.balance !== undefined) {
    const balanceValue = getRowValue(row, headerMap, "balance");
    if (
      balanceValue !== undefined &&
      balanceValue !== null &&
      String(balanceValue).trim() !== ""
    ) {
      const balanceResult = parseAmountValue(balanceValue);
      if (balanceResult.error) {
        warnings.push("INVALID_BALANCE");
      } else {
        balancePaise = balanceResult.paise;
      }
    }
  }

  const description = getRowValue(row, headerMap, "description");
  const bankReference = getRowValue(row, headerMap, "reference");

  return {
    date: dateResult.date || null,
    description:
      typeof description === "string" ? description.trim() : null,
    amountPaise,
    type,
    balancePaise,
    bankReference:
      typeof bankReference === "string" ? bankReference.trim() || null : null,
    errors,
    warnings,
  };
};

// File signature detection
const detectFileType = (buffer) => {
  if (buffer.length < 4) return null;

  // Check for PDF (%PDF-)
  if (buffer.toString("utf8", 0, 4) === "%PDF") return "pdf";

  // Check for ZIP / XLSX (PK signature)
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return "xlsx";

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

// Group text items by vertical position (row)
// Items within tolerance of each other's top coordinate belong to the same row
const groupTextItemsByRow = (textItems, tolerance = 5) => {
  if (textItems.length === 0) return [];

  // Sort by top position first, then left position
  const sorted = [...textItems].sort((a, b) => {
    if (a.top !== b.top) return a.top - b.top;
    return a.left - b.left;
  });

  const groups = [];
  let currentGroup = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const current = sorted[i];

    // If the top difference is within tolerance, same row
    if (Math.abs(current.top - prev.top) <= tolerance) {
      currentGroup.push(current);
    } else {
      groups.push(currentGroup);
      currentGroup = [current];
    }
  }
  groups.push(currentGroup);

  return groups;
};

// Map grouped text items to canonical transaction fields
// Expected column order: Date, Description, Debit, Credit, Balance, Reference
const mapGroupedItemsToTransaction = (group, isFirstGroup = true) => {
  // Sort group by left position to determine column order
  const sorted = [...group].sort((a, b) => a.left - b.left);

  // Extract text content sorted by position
  const texts = sorted.map((item) => item.text.trim());

  // Column position thresholds derived from actual PDF header positions:
  //   Date: ~49.5, Description: ~131.8, Debit: ~262.0, Credit: ~324.4,
  //   Balance: ~394.0, Reference: ~463.6
  const COLUMN_RANGES = {
    date: { min: 0, max: 90 },
    description: { min: 90, max: 197 },
    debit: { min: 197, max: 293 },
    credit: { min: 293, max: 359 },
    balance: { min: 359, max: 429 },
    reference: { min: 429, max: Infinity },
  };

  const getColumnFromPosition = (left) => {
    for (const [col, range] of Object.entries(COLUMN_RANGES)) {
      if (left >= range.min && left < range.max) return col;
    }
    return null;
  };

  const headerPatterns = [
    /^date$/i,
    /^description$/i,
    /^debit$/i,
    /^credit$/i,
    /^balance$/i,
    /^reference$/i,
    /^total$/i,
  ];

  const isHeaderText = (text) => {
    return headerPatterns.some((pattern) => pattern.test(text));
  };

  // Determine which canonical fields are present based on text content and position
  // Typical bank statement column order: Date, Description, Debit, Credit, Balance, Reference
  const fieldIndices = {
    date: -1,
    description: -1,
    debit: -1,
    credit: -1,
    balance: -1,
    reference: -1,
  };

  // Heuristic: identify fields by their content patterns and positional order
  for (let i = 0; i < texts.length; i++) {
    const text = texts[i];

    // Skip header pattern texts
    if (isHeaderText(text)) {
      continue;
    }

    // Date patterns: YYYY-MM-DD or DD-MMM-YYYY or DD/MM/YYYY
    const isDate =
      /^\d{4}-\d{2}-\d{2}$/.test(text) ||
      /^\d{1,2}-\w{3}-\d{4}$/.test(text) ||
      /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}$/.test(text);

    // Reference patterns: REF:, UPI:, TRX:, etc.
    const isReference = extractReferenceFromText(text) !== null;

    // Amount patterns: decimal numbers, possibly with $ or ₹
    const parsedAmount = isAmountText(text);

    // Description: anything that's not date, amount, or reference
    const isDescription =
      !isDate && !isReference && !parsedAmount && /[a-zA-Z]/.test(text);

    // Position-based assignment: first non-date text is likely description,
    // positions after that follow the typical bank statement order
    if (isDescription && fieldIndices.description === -1) {
      fieldIndices.description = i;
    } else if (isDate && fieldIndices.date === -1) {
      fieldIndices.date = i;
    } else if (isReference && fieldIndices.reference === -1) {
      fieldIndices.reference = i;
    } else if (parsedAmount) {
      // Amounts: the first amount after the description is typically debit or credit
      if (fieldIndices.debit === -1 && i > (fieldIndices.description || 0)) {
        fieldIndices.debit = i;
      } else if (fieldIndices.credit === -1 && i > (fieldIndices.description || 0)) {
        fieldIndices.credit = i;
      }
    }
  }

  // Determine the most likely field assignments based on positional order
  // In a typical bank statement: [0]=Date, [1]=Description, [2]=Debit or Credit, [3]=Credit or Debit, [4]=Balance, [5]=Reference
  // But we need to be flexible

  // Assign fields based on positional order, skipping duplicates
  const assigned = {};

  // If we have at least 6 items in positional order, use standard mapping
  if (texts.length >= 6) {
    assigned.date = texts[0];
    assigned.description = texts[1];
    // Set debit/credit based on LEFT column position, not just array position
    // This handles both expense (debit at pos 2) and income (credit at pos 3) transactions
    if (texts[2] !== "" && isAmountText(texts[2]) && !/^REF:/i.test(texts[2])) {
      const col2 = getColumnFromPosition(sorted[2].left);
      if (col2 === 'debit' || col2 === null) {
        assigned.debit = texts[2];
      } else if (col2 === 'credit') {
        assigned.credit = texts[2];
      }
    }
    if (texts[3] !== "" && isAmountText(texts[3]) && !/^REF:/i.test(texts[3])) {
      const col3 = getColumnFromPosition(sorted[3].left);
      if (col3 === 'credit' || col3 === null) {
        assigned.credit = texts[3];
      } else if (col3 === 'debit') {
        assigned.debit = texts[3];
      }
    }
    if (texts[4] && !/^REF:/i.test(texts[4])) {
      const col4 = getColumnFromPosition(sorted[4].left);
      if (col4 === 'balance' || col4 === null) {
        assigned.balance = texts[4];
      }
    }
    if (texts[5] && !/^REF:/i.test(texts[5])) {
      const col5 = getColumnFromPosition(sorted[5].left);
      if (col5 === 'reference' || col5 === null) {
        assigned.reference = texts[5];
      }
    }
  } else if (texts.length >= 4) {
    // Fewer fields: assign what we can using coordinate-based column detection
    if (!assigned.date && texts[0] && !isAmountText(texts[0]) && !/^REF:/i.test(texts[0])) {
      assigned.date = texts[0];
    }
    if (!assigned.description && texts[1] && !isAmountText(texts[1]) && !/^REF:/i.test(texts[1])) {
      assigned.description = texts[1];
    }

    // Assign amounts to debit/credit/balance based on LEFT column position
    for (let i = 0; i < texts.length; i++) {
      const text = texts[i];
      const item = sorted[i];
      const left = item ? item.left : 0;
      const column = getColumnFromPosition(left);

      if (isAmountText(text) && !/^REF:/i.test(text)) {
        if (column === 'debit' && !assigned.debit) {
          assigned.debit = text;
        } else if (column === 'credit' && !assigned.credit) {
          assigned.credit = text;
        } else if (column === 'balance' && !assigned.balance) {
          assigned.balance = text;
        }
      }
    }

    if (!assigned.reference && texts.some((t) => /^REF:/i.test(t))) {
      assigned.reference = texts.find((t) => /^REF:/i.test(t));
    }
  }

  return assigned;
};

const isAmbiguousOcrNumeric = (text) => {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (trimmed.length < 2) return false;
  if (!/\d/.test(trimmed)) return false;
  if (!/^[0-9OoIlSsBb,.\-+()₹$]+$/.test(trimmed)) return false;
  return /[OoIlSsBb]/.test(trimmed);
};

const withOcrTimeout = (promise, timeoutMs) =>
  new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const error = new Error(`OCR timed out after ${timeoutMs} ms`);
      error.code = "OCR_TIMEOUT";
      reject(error);
    }, timeoutMs);

    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    );
  });

// Convert one OCR line (with word boxes) into column-like text items.
// Words are merged into cells using horizontal gaps, then coordinates are
// scaled from rendered pixels into PDF points so the existing position-aware
// normalization logic can be reused.
const buildOcrLineItems = (line, renderPage, pageNumber, lineIndex) => {
  if (!line || !Array.isArray(line.words)) return [];

  const words = line.words
    .filter(
      (word) =>
        word &&
        typeof word.text === "string" &&
        word.text.trim() !== "" &&
        Number.isFinite(Number(word.left)) &&
        Number.isFinite(Number(word.top))
    )
    .map((word) => ({
      text: word.text.trim(),
      left: Number(word.left),
      top: Number(word.top),
      width: Math.max(0, Number(word.width) || 0),
      height: Math.max(1, Number(word.height) || 1),
      confidence:
        typeof word.confidence === "number" && Number.isFinite(word.confidence)
          ? word.confidence
          : 0,
    }))
    .sort((a, b) => a.left - b.left);

  if (words.length === 0) return [];

  const heights = words.map((word) => word.height).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] || 12;
  // Normal word spaces are much smaller than table column gaps.
  const cellGapThreshold = Math.max(4, medianHeight * 0.8);

  const cells = [];
  let current = null;

  for (const word of words) {
    const wordRight = word.left + word.width;
    const wordBottom = word.top + word.height;

    if (!current) {
      current = {
        words: [word],
        left: word.left,
        right: wordRight,
        top: word.top,
        bottom: wordBottom,
      };
      continue;
    }

    const gap = word.left - current.right;
    if (gap <= cellGapThreshold) {
      current.words.push(word);
      current.right = Math.max(current.right, wordRight);
      current.top = Math.min(current.top, word.top);
      current.bottom = Math.max(current.bottom, wordBottom);
    } else {
      cells.push(current);
      current = {
        words: [word],
        left: word.left,
        right: wordRight,
        top: word.top,
        bottom: wordBottom,
      };
    }
  }
  if (current) cells.push(current);

  const imageWidth = Number(renderPage.width) || 1;
  const imageHeight = Number(renderPage.height) || 1;
  const pdfWidth = Number(renderPage.pdfWidth) || imageWidth;
  const pdfHeight = Number(renderPage.pdfHeight) || imageHeight;

  return cells.map((cell) => {
    const confidenceValues = cell.words.map((word) =>
      typeof word.confidence === "number" && Number.isFinite(word.confidence)
        ? word.confidence
        : 0
    );
    const confidence =
      confidenceValues.length > 0
        ? confidenceValues.reduce((sum, value) => sum + value, 0) /
          confidenceValues.length
        : 0;

    const left = (cell.left / imageWidth) * pdfWidth;
    const right = (cell.right / imageWidth) * pdfWidth;
    const topPdf = pdfHeight - (cell.bottom / imageHeight) * pdfHeight;
    const heightPdf = ((cell.bottom - cell.top) / imageHeight) * pdfHeight;

    return {
      text: cell.words.map((word) => word.text).join(" "),
      direction: "ltr",
      width: Math.max(0, right - left),
      height: Math.max(1, heightPdf),
      top: topPdf,
      left,
      transform: [],
      // Keep above the tiny-font metadata filter used for PDF footers.
      fontSize: OCR_ITEM_FONT_SIZE,
      fontName: "OCR",
      fontOriginName: "OCR",
      bold: false,
      italic: false,
      black: false,
      color: "[]",
      isLikelyHeader: false,
      source: "ocr",
      confidence,
      pageNumber,
      ocrLine: lineIndex,
    };
  });
};

export const buildOcrPageItems = (ocrPage, renderPage) => {
  if (!ocrPage || !Array.isArray(ocrPage.lines)) return [];
  const pageNumber = Number(renderPage && renderPage.pageNumber) || 1;
  const items = [];
  ocrPage.lines.forEach((line, index) => {
    items.push(...buildOcrLineItems(line, renderPage || {}, pageNumber, index));
  });
  return items;
};

// Normalize extracted PDF text items into transaction rows
const normalizePDFTextItems = (pageTexts) => {
  const rows = [];

  // Group text items by row (vertical proximity)
  const rowGroups = groupTextItemsByRow(pageTexts, 8);

  for (const group of rowGroups) {
    // Skip groups that consist entirely of header-like text
    const allAreHeaders = group.every(
      (item) => /^(date|description|debit|credit|balance|reference)$/i.test(item.text)
    );
    if (allAreHeaders) {
      continue;
    }

    // Skip groups containing PDF footer metadata (URLs, page numbers, tiny font)
    const hasMetadataUrl = group.some((item) =>
      typeof item.text === 'string' && item.text.includes('file://')
    );
    const allTinyFont = group.every((item) => item.fontSize !== undefined && item.fontSize < 9);
    if (hasMetadataUrl || allTinyFont) {
      continue;
    }

    const fieldMap = mapGroupedItemsToTransaction(group);
    const ocrItems = group.filter((item) => item && item.source === "ocr");
    const isOcrRow = ocrItems.length > 0;

    // Build the normalized transaction row using fieldMap for position-aware extraction
    const row = {
      date: fieldMap.date ? parseDateValue(fieldMap.date).date || fieldMap.date : null,
      description:
        typeof fieldMap.description === "string"
          ? fieldMap.description.trim()
          : null,
      amountPaise: null,
      type: null,
      balancePaise: null,
      bankReference: fieldMap.reference ? fieldMap.reference.trim() : null,
      errors: [],
      warnings: [],
    };

    if (isOcrRow) {
      const confidenceValues = ocrItems.map((item) =>
        typeof item.confidence === "number" && Number.isFinite(item.confidence)
          ? item.confidence
          : 0
      );
      row.confidence =
        confidenceValues.reduce((sum, value) => sum + value, 0) /
        confidenceValues.length;
      row.source = "ocr";
      row.pageNumber = ocrItems[0].pageNumber ?? null;
    }

    let typeFromColumn = false;

// Extract amount and type using field position information from fieldMap
    // fieldMap contains text values for each canonical field (set by mapGroupedItemsToTransaction)
    // We determine the amount and type based on which fields are present.

    // Helper: safely parse amount from a text string
    const tryParseAmount = (text) => {
      if (typeof text !== "string" || text.trim() === "") return null;
      const result = parseAmountValue(text);
      return result.paise !== null ? result.paise : null;
    };

    // Determine amount and type based on fieldMap contents
    // Priority: debit amount -> expense, credit amount -> income
    // If both are present, debit takes precedence (expense)
    // If only one is present, that one determines the type

    let amountPaiseFromDebit = null;
    let amountPaiseFromCredit = null;
    let typeFromDebit = null;
    let typeFromCredit = null;

    // Check for debit amount
    if (fieldMap.debit !== undefined && fieldMap.debit !== "DUPLICATE" && typeof fieldMap.debit === "string") {
      amountPaiseFromDebit = tryParseAmount(fieldMap.debit);
      if (amountPaiseFromDebit !== null) {
        typeFromDebit = "expense";
      }
    }

    // Check for credit amount
    if (fieldMap.credit !== undefined && fieldMap.credit !== "DUPLICATE" && typeof fieldMap.credit === "string") {
      amountPaiseFromCredit = tryParseAmount(fieldMap.credit);
      if (amountPaiseFromCredit !== null) {
        typeFromCredit = "income";
      }
    }

    // Determine final amount and type
    // If debit amount present, use it (expense)
    if (amountPaiseFromDebit !== null) {
      row.amountPaise = amountPaiseFromDebit;
      row.type = "expense";
      typeFromColumn = true;
    }
    // Else if credit amount present, use it (income)
    else if (amountPaiseFromCredit !== null) {
      row.amountPaise = amountPaiseFromCredit;
      row.type = "income";
      typeFromColumn = true;
    }
    // Fallback: try Case 1 (direct amount mapping)
    else if (fieldMap.amount !== undefined && fieldMap.amount !== "DUPLICATE") {
      const parsedPaise = tryParseAmount(fieldMap.amount);
      if (parsedPaise !== null) {
        row.amountPaise = parsedPaise;
        // Determine type from debit/credit if available
        if (fieldMap.debit !== undefined && fieldMap.debit !== "DUPLICATE" && typeof fieldMap.debit === "string") {
          row.type = "expense";
          typeFromColumn = true;
        } else if (fieldMap.credit !== undefined && fieldMap.credit !== "DUPLICATE" && typeof fieldMap.credit === "string") {
          row.type = "income";
          typeFromColumn = true;
        } else {
          row.type = "expense"; // default
        }
      }
    }
    // Fallback: Case 3 - detect from group texts
    else {
      const groupTexts = group.map((item) => item.text.trim()).filter((t) => t.length > 0);
      const amountTexts = groupTexts.filter((t) => isAmountText(t));

      if (!isOcrRow) {
        if (amountTexts.length >= 1) {
          const firstAmountPaise = tryParseAmount(amountTexts[0]);
          if (firstAmountPaise !== null) {
            row.amountPaise = firstAmountPaise;
            row.type = "expense"; // default fallback
          }
          if (amountTexts.length >= 2) {
            const secondAmountPaise = tryParseAmount(amountTexts[1]);
            if (secondAmountPaise !== null && row.amountPaise !== null) {
              if (row.type === "expense") {
                row.type = "income";
              }
            }
          }
        }
      } else if (
        fieldMap.balance === undefined ||
        fieldMap.balance === "DUPLICATE"
      ) {
        // OCR rows may only use the fallback when a single unambiguous amount
        // exists and no balance column was mapped (which could otherwise be
        // mistaken for the transaction amount).
        if (amountTexts.length === 1) {
          const onlyAmountPaise = tryParseAmount(amountTexts[0]);
          if (onlyAmountPaise !== null) {
            row.amountPaise = onlyAmountPaise;
            row.type = "expense"; // type remains flagged as uncertain
          }
        }
      }
    }

    // Extract balance if a balance field is mapped with a text value
    if (
      fieldMap.balance !== undefined &&
      fieldMap.balance !== "DUPLICATE" &&
      typeof fieldMap.balance === "string"
    ) {
      const parsedBal = tryParseAmount(fieldMap.balance);
      if (parsedBal !== null && parsedBal !== row.amountPaise) {
        row.balancePaise = parsedBal;
      }
    }

    // If we have a valid date, this is a valid transaction row
    if (row.date) {
      const dateValidation = parseDateValue(row.date);
      if (dateValidation.error) {
        // For OCR rows with a suspicious numeric-looking date, keep the row
        // flagged as invalid instead of silently dropping or guessing a date.
        if (
          isOcrRow &&
          typeof fieldMap.date === "string" &&
          isAmbiguousOcrNumeric(fieldMap.date)
        ) {
          row.date = null;
          row.errors.push("INVALID_DATE");
          row.warnings.push("OCR_AMBIGUOUS_VALUE");
          if (row.confidence < OCR_MIN_CONFIDENCE) {
            row.warnings.push("LOW_OCR_CONFIDENCE");
          }
          rows.push(row);
        }
        // Not a valid date - skip this row (likely a header row)
        continue;
      }
      row.date = dateValidation.date;
      // Determine transaction type based on which amount fields are present
      // If debit is present -> expense; if credit is present -> income
      if (row.amountPaise !== null) {
        if (fieldMap.debit !== undefined && fieldMap.debit !== "DUPLICATE" && typeof fieldMap.debit === "string") {
          row.type = "expense";
          typeFromColumn = true;
        } else if (fieldMap.credit !== undefined && fieldMap.credit !== "DUPLICATE" && typeof fieldMap.credit === "string") {
          row.type = "income";
          typeFromColumn = true;
        }
      }

      if (isOcrRow) {
        if (row.confidence < OCR_MIN_CONFIDENCE) {
          row.warnings.push("LOW_OCR_CONFIDENCE");
        }

        const suspiciousValue = group.some((item) =>
          isAmbiguousOcrNumeric(item.text)
        );
        if (suspiciousValue) {
          row.warnings.push("OCR_AMBIGUOUS_VALUE");
        }

        const debitField = fieldMap.debit;
        const creditField = fieldMap.credit;
        const hasDebitAmount =
          typeof debitField === "string" &&
          debitField !== "DUPLICATE" &&
          isAmountText(debitField);
        const hasCreditAmount =
          typeof creditField === "string" &&
          creditField !== "DUPLICATE" &&
          isAmountText(creditField);

        if (hasDebitAmount && hasCreditAmount) {
          row.warnings.push("OCR_DEBIT_CREDIT_AMBIGUOUS");
          row.errors.push("DEBIT_CREDIT_AMBIGUOUS");
        }

        if (!typeFromColumn && !hasDebitAmount && !hasCreditAmount) {
          row.warnings.push("OCR_TYPE_UNCERTAIN");
        }

        if (row.amountPaise === null) {
          if (group.length < 2) continue;
          row.warnings.push("OCR_AMOUNT_NOT_RECOGNIZED");
          row.errors.push("MISSING_AMOUNT");
        }
      }

      rows.push(row);
    }
  }

  return rows;
};

const FATAL_PARSE_ERRORS = new Set([
  "INVALID_PDF",
  "PDF_PARSE_ERROR",
  "PDF_PARSING_TIMEOUT",
  "EMPTY_PDF",
  "PAGE_LIMIT_EXCEEDED",
]);

const isOcrLanguageAvailable = (language, installedLanguages) => {
  if (!Array.isArray(installedLanguages) || installedLanguages.length === 0) {
    return true; // Let Tesseract report a language error if it cannot load it.
  }
  const installed = new Set(
    installedLanguages.map((lang) => String(lang).trim().toLowerCase())
  );
  return String(language)
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .every((part) => installed.has(part));
};

const ocrErrorWarningCode = (error) => {
  const code = error && error.code;
  if (code === "OCR_TIMEOUT") return "OCR_TIMEOUT";
  if (code === "OCR_UNAVAILABLE") return "OCR_UNAVAILABLE";
  if (code === "OCR_LANGUAGE_UNAVAILABLE") return "OCR_LANGUAGE_UNAVAILABLE";
  return "OCR_FAILED";
};

const applyOCRToPages = async (buffer, result, options = {}) => {
  const pagesNeedingOcr = [];

  result.pages.forEach((page, index) => {
    if (Array.isArray(page.texts) && page.texts.length > 0) {
      page.textSource = "text";
    } else {
      page.textSource = "none";
      pagesNeedingOcr.push({ page, pageNumber: index + 1 });
    }
  });

  const envLanguage =
    (process.env.TESSERACT_LANG && process.env.TESSERACT_LANG.trim()) ||
    (process.env.OCR_LANGUAGE && process.env.OCR_LANGUAGE.trim()) ||
    OCR_DEFAULT_LANGUAGE;
  const ocrInfo = {
    used: false,
    available: null,
    engine: null,
    language:
      (typeof options.ocrLanguage === "string" && options.ocrLanguage.trim()) ||
      (typeof options.language === "string" && options.language.trim()) ||
      envLanguage,
    pages: [],
  };
  result.ocr = ocrInfo;

  if (pagesNeedingOcr.length === 0) return;
  if (
    Array.isArray(result.errors) &&
    result.errors.some((code) => FATAL_PARSE_ERRORS.has(code))
  ) {
    return;
  }

  const timeoutMs =
    Number.isFinite(Number(options.ocrTimeoutMs)) &&
    Number(options.ocrTimeoutMs) > 0
      ? Number(options.ocrTimeoutMs)
      : OCR_DEFAULT_TIMEOUT_MS;

  const ocrConfig = {
    tesseractPath: options.tesseractPath,
    language: ocrInfo.language,
    timeoutMs,
    psm: options.ocrPsm,
  };

  const hasInjectedRunner = typeof options.ocrRunner === "function";

  if (!hasInjectedRunner) {
    const info = await getTesseractInfo(ocrConfig);
    ocrInfo.available = info.available;
    ocrInfo.engine = info.version || null;
    ocrInfo.executable = info.path || null;
    ocrInfo.languages = info.languages || [];

    if (!info.available) {
      result.warnings.push("OCR_UNAVAILABLE");
      ocrInfo.error = info.error || "OCR_UNAVAILABLE";
      return;
    }

    if (!isOcrLanguageAvailable(ocrInfo.language, info.languages)) {
      result.warnings.push("OCR_LANGUAGE_UNAVAILABLE");
      ocrInfo.error = "OCR_LANGUAGE_UNAVAILABLE";
      return;
    }
  } else {
    ocrInfo.available = true;
    ocrInfo.engine = "injected-runner";
    ocrInfo.languages = [ocrInfo.language];
  }

  const renderer =
    typeof options.renderPdfPages === "function"
      ? options.renderPdfPages
      : renderPDFPages;
  const pageNumbers = pagesNeedingOcr.map((entry) => entry.pageNumber);
  const renderScale = Number(options.renderScale) > 0 ? Number(options.renderScale) : OCR_RENDER_SCALE;
  const renderTimeoutMs =
    Number(options.renderTimeoutMs) > 0 ? Number(options.renderTimeoutMs) : OCR_DEFAULT_TIMEOUT_MS;

  try {
    for await (const rendered of renderer(buffer, {
      pageNumbers,
      scale: renderScale,
      timeoutMs: renderTimeoutMs,
    })) {
      const pageNumber = Number(rendered && rendered.pageNumber);
      const target = pagesNeedingOcr.find(
        (entry) => entry.pageNumber === pageNumber
      );
      if (!target) continue;

      if (!rendered.ok) {
        const code = rendered.error || "PDF_RENDER_FAILED";
        result.warnings.push(
          code === "PDF_RENDER_TIMEOUT"
            ? `PDF_RENDER_TIMEOUT_page_${pageNumber}`
            : `PDF_RENDER_FAILED_page_${pageNumber}`
        );
        ocrInfo.pages.push({
          pageNumber,
          status: "render_failed",
          error: code,
        });
        continue;
      }

      try {
        const ocrPromise = hasInjectedRunner
          ? options.ocrRunner({
              imageBuffer: rendered.buffer,
              pageNumber,
              render: rendered,
              config: { ...ocrConfig },
            })
          : runOCRImage(rendered.buffer, pageNumber, ocrConfig);

        // Injected runners and the default engine are both bounded by a timeout.
        const ocrPage = await withOcrTimeout(
          ocrPromise,
          timeoutMs + (hasInjectedRunner ? 0 : 250)
        );
        const items = buildOcrPageItems(ocrPage, rendered);

        target.page.texts = items;
        target.page.textSource = items.length > 0 ? "ocr" : "none";
        target.page.width = rendered.pdfWidth || target.page.width;
        target.page.height = rendered.pdfHeight || target.page.height;
        target.page.ocr = {
          pageNumber,
          language: ocrInfo.language,
          confidence:
            typeof (ocrPage && ocrPage.confidence) === "number"
              ? ocrPage.confidence
              : 0,
          text:
            ocrPage && typeof ocrPage.text === "string"
              ? ocrPage.text
              : items.map((item) => item.text).join("\n"),
          lineCount:
            ocrPage && Array.isArray(ocrPage.lines)
              ? ocrPage.lines.length
              : 0,
        };

        if (items.length === 0) {
          result.warnings.push(`OCR_EMPTY_TEXT_page_${pageNumber}`);
          ocrInfo.pages.push({
            pageNumber,
            status: "empty",
            confidence: target.page.ocr.confidence,
          });
        } else {
          ocrInfo.used = true;
          ocrInfo.pages.push({
            pageNumber,
            status: "ocr",
            confidence: target.page.ocr.confidence,
            lineCount: target.page.ocr.lineCount,
            textLength: target.page.ocr.text.length,
          });
        }
      } catch (error) {
        const warningCode = ocrErrorWarningCode(error);
        result.warnings.push(`${warningCode}_page_${pageNumber}`);
        ocrInfo.pages.push({
          pageNumber,
          status: "ocr_failed",
          error: error && error.code ? error.code : "OCR_FAILED",
        });
      }
    }
  } catch (error) {
    const code = error && error.code ? error.code : "PDF_RENDER_FAILED";
    result.warnings.push(
      String(code).includes("TIMEOUT") ? "PDF_RENDER_TIMEOUT" : "PDF_RENDER_FAILED"
    );
    ocrInfo.error = code;
  }

  if (ocrInfo.pages.length === 0 && ocrInfo.used === false && !ocrInfo.error) {
    result.warnings.push("PDF_RENDER_FAILED");
    ocrInfo.error = "PDF_RENDER_FAILED";
  }
};

// Main parse function - dispatches based on file signature
export const parsePDFBuffer = async (buffer, options = {}) => {
  // Input validation
  if (!Buffer.isBuffer(buffer)) {
    return {
      pages: [],
      errors: ["INVALID_INPUT"],
      warnings: [],
    };
  }

  if (buffer.length === 0) {
    return {
      pages: [],
      errors: ["EMPTY_PDF"],
      warnings: [],
    };
  }

  if (buffer.length > MAX_INPUT_BYTES) {
    return {
      pages: [],
      errors: ["FILE_TOO_LARGE"],
      warnings: [],
    };
  }

  // Detect file type from signature
  const fileType = detectFileType(buffer);

  // Only PDF is supported in this stage (must have %PDF- signature)
  if (fileType !== "pdf" || buffer.toString("utf8", 0, 4) !== "%PDF") {
    return {
      pages: [],
      errors: ["INVALID_FILE_TYPE"],
      warnings: ["Unsupported file format: expected PDF (%PDF- signature)"],
    };
  }

  // Parse with pdf-parser
  const result = await parsePDF(buffer);

  // Ensure rows is always present, even for parse errors and scanned PDFs
  if (!Array.isArray(result.rows)) {
    result.rows = [];
  }

  // Detect PDF type
  result.pdfType = detectPdfType(result.pages);

  // If no text layer detected on any page, flag as scanned PDF
  if (result.pdfType === "scanned") {
    result.warnings.push("SCANNED_PDF_DETECTED");
  } else if (result.pdfType === "mixed") {
    result.warnings.push("MIXED_PDF_DETECTED");
  }

  // OCR only pages without a usable text layer (scanned or mixed PDFs)
  await applyOCRToPages(buffer, result, options);

  // Detect bank after OCR so scanned statements can also identify the bank
  result.bankInfo = detectBank(result.pages);

  // Normalize page by page to preserve page order, keeping existing text
  // extraction behavior for text-based pages.
  const normalizedRows = [];
  for (const page of result.pages) {
    if (Array.isArray(page.texts) && page.texts.length > 0) {
      normalizedRows.push(...normalizePDFTextItems(page.texts));
    }
  }
  result.rows = normalizedRows;

  return result;
};

// Internal PDF parsing using pdf-parser's pdf2json callback
const parsePDF = async (buffer) => {
  const errors = [];
  const warnings = [];
  const pages = [];

  if (buffer.length === 0) {
    errors.push("EMPTY_PDF");
    return { pages, errors, warnings };
  }

  if (buffer.length > MAX_INPUT_BYTES) {
    errors.push("FILE_TOO_LARGE");
    return { pages, errors, warnings };
  }

  // Only PDF is supported in this stage
  if (buffer.toString("utf8", 0, 4) !== "%PDF") {
    return {
      pages,
      errors: ["INVALID_FILE_TYPE"],
      warnings: ["Expected a PDF file (%PDF- signature)"],
    };
  }

  let pdf2json;
  try {
    const pdfMod = await import("../node_modules/pdf-parser/index.js");
    pdf2json = pdfMod.pdf2json;
  } catch (e) {
    errors.push("PARSER_ERROR");
    warnings.push("Failed to load pdf-parser module");
    return { pages, errors, warnings };
  }

  // pdf-parser pdf2json uses callback pattern; wrap in Promise with timeout.
  // Pass a byteOffset-0 copy: old pdf.js sub-streams read from bytes.buffer and
  // misread small Node Buffers that are views into a pooled ArrayBuffer.
  const pdfBytes = new Uint8Array(buffer.length);
  pdfBytes.set(buffer);

  let pdfResult;
  try {
    pdfResult = await new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error("PDF_PARSING_TIMEOUT"));
      }, 30000);

      pdf2json(pdfBytes, (err, result) => {
        clearTimeout(timeoutId);
        if (err) {
          reject(err);
        } else {
          resolve(result);
        }
      });
    });
  } catch (e) {
    errors.push("PDF_PARSE_ERROR");
    return { pages, errors, warnings };
  }

  if (!pdfResult || !Array.isArray(pdfResult.pages) || pdfResult.pages.length === 0) {
    errors.push("INVALID_PDF");
    return { pages, errors, warnings };
  }

  const numPages = pdfResult.pdfInfo?.numPages || pdfResult.pages.length || 0;
  if (numPages === 0) {
    warnings.push("EMPTY_PDF");
    return { pages, errors, warnings };
  }

  if (numPages > MAX_PAGES) {
    errors.push("PAGE_LIMIT_EXCEEDED");
    return { pages, errors, warnings };
  }

  // Process all pages
  const allPages = [];
  const allPageTexts = [];

  for (const pageData of pdfResult.pages) {
    const page = {
      pageId: pageData.pageId || 0,
      width: pageData.width || 0,
      height: pageData.height || 0,
      texts: [],
    };

    // Extract text items
    const textItems = pageData.texts || [];

    // Limit text items
    const limitedItems = textItems.slice(0, MAX_TEXT_ITEMS_PER_PAGE);

    for (const item of limitedItems) {
      // Item structure from pdf-parser:
      // { text, dir, width, height, transform[5]=top, transform[4]=left, transform, fontSize, fontName, fontOriginName, bold, italic, black, color }
      const text = item.text || "";
      if (text.trim() === "") continue;

      // Check if this looks like a header row based on font attributes
      const fontSize = item.fontSize || 0;
      const isBold = item.bold === true;
      const isColored = item.color && item.color !== "[]";

      const isLikelyHeader = fontSize > 10 || isBold || isColored;

      page.texts.push({
        text,
        direction: item.dir || "ltr",
        width: item.width || 0,
        height: item.height || 0,
        top: item.transform ? item.transform[5] : 0,
        left: item.transform ? item.transform[4] : 0,
        transform: item.transform || [],
        fontSize,
        fontName: item.fontName || "",
        fontOriginName: item.fontOriginName || "",
        bold: isBold,
        italic: item.italic || false,
        black: item.black || false,
        color: item.color || "[]",
        isLikelyHeader,
      });
    }

    // If no text was extracted, this page is likely scanned
    if (page.texts.length === 0) {
      warnings.push(`NO_USABLE_TEXT_page_${page.pageId}`);
    }

    allPages.push(page);
    allPageTexts.push(...page.texts);
  }

  // Legacy pdf-parser appends pages as async parsing completes, which can
  // reorder multi-page documents. Reorder using actual PDF page order.
  if (allPages.length > 1) {
    try {
      const pageInfo = await getPDFPageTextInfo(buffer, { timeoutMs: 15000 });
      if (Array.isArray(pageInfo) && pageInfo.length === allPages.length) {
        const used = new Set();
        const ordered = [];

        const textBigrams = (text) => {
          const grams = new Set();
          for (let i = 0; i < text.length - 1; i++) {
            grams.add(text.slice(i, i + 2));
          }
          return grams;
        };

        const similarity = (a, b) => {
          if (!a || !b) return 0;
          if (a === b) return Number.MAX_SAFE_INTEGER;
          if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length);
          const gramsA = textBigrams(a);
          const gramsB = textBigrams(b);
          let common = 0;
          for (const gram of gramsA) {
            if (gramsB.has(gram)) common++;
          }
          return common;
        };

        const pageText = (page) =>
          (page.texts || []).map((item) => item.text || "").join("").replace(/\s+/g, "");

        for (const marker of pageInfo) {
          let bestIndex = -1;
          let bestScore = -1;

          if (marker.hasText) {
            for (let i = 0; i < allPages.length; i++) {
              if (used.has(i) || allPages[i].texts.length === 0) continue;
              const score = similarity(pageText(allPages[i]), marker.normalizedText);
              if (score > bestScore) {
                bestScore = score;
                bestIndex = i;
              }
            }
          } else {
            for (let i = 0; i < allPages.length; i++) {
              if (used.has(i)) continue;
              const candidate = allPages[i];
              let score = candidate.texts.length === 0 ? 1 : 0;
              if (
                Math.abs((candidate.width || 0) - marker.width) < 2 &&
                Math.abs((candidate.height || 0) - marker.height) < 2
              ) {
                score += 1;
              }
              if (score > bestScore) {
                bestScore = score;
                bestIndex = i;
              }
            }
          }

          if (bestIndex === -1) {
            bestIndex = allPages.findIndex((_, i) => !used.has(i));
          }
          if (bestIndex !== -1) {
            used.add(bestIndex);
            ordered.push(allPages[bestIndex]);
          }
        }

        if (ordered.length === allPages.length) {
          allPages.splice(0, allPages.length, ...ordered);
        }
      }
    } catch {
      // Keep legacy page order if page-order inspection fails.
    }
  }

  return { pages: allPages, errors, warnings };
};

// Export test utilities and public API
export const __testables = {
  HEADER_ALIASES,
  normalizeHeader,
  buildHeaderMap,
  parseDateValue,
  parseAmountValue,
  normalizeTransaction,
  normalizePDFTextItems,
  detectFileType,
  OCR_MIN_CONFIDENCE,
};

// Detect PDF type based on text layer availability across pages
const detectPdfType = (pages) => {
  if (!Array.isArray(pages) || pages.length === 0) {
    return "unsupported";
  }

  const pagesWithText = pages.filter(
    (p) => p.texts && p.texts.length > 0
  ).length;
  const totalPages = pages.length;

  if (pagesWithText === 0) {
    return "scanned";
  }
  if (pagesWithText === totalPages) {
    return "text-based";
  }
  return "mixed";
};

// Detect bank name from extracted text (best-effort)
const detectBank = (pages) => {
  if (!Array.isArray(pages) || pages.length === 0) {
    return { name: "Unknown / Generic Bank Statement", confidence: 0 };
  }

  // Collect text from first few pages for bank detection
  const sampleText = pages
    .slice(0, 3)
    .flatMap((p) => (p.texts || []).map((t) => t.text))
    .join(" ")
    .toLowerCase();

  const bankPatterns = [
    { name: "State Bank of India", patterns: ["state bank of india", "sbi"] },
    { name: "Punjab National Bank", patterns: ["punjab national bank", "pnb"] },
    { name: "Bank of Baroda", patterns: ["bank of baroda", "bob"] },
    { name: "Canara Bank", patterns: ["canara bank"] },
    { name: "Union Bank of India", patterns: ["union bank of india"] },
    { name: "Bank of India", patterns: ["bank of india"] },
    { name: "Indian Bank", patterns: ["indian bank"] },
    { name: "Central Bank of India", patterns: ["central bank of india"] },
    { name: "HDFC Bank", patterns: ["hdfc bank", "hdfc"] },
    { name: "ICICI Bank", patterns: ["icici bank", "icici"] },
    { name: "Axis Bank", patterns: ["axis bank", "axis"] },
    { name: "Kotak Mahindra Bank", patterns: ["kotak mahindra bank", "kotak"] },
    { name: "IDFC FIRST Bank", patterns: ["idfc first bank", "idfc"] },
    { name: "IndusInd Bank", patterns: ["indusind bank", "indusind"] },
    { name: "Yes Bank", patterns: ["yes bank", "yesbank"] },
    { name: "Federal Bank", patterns: ["federal bank"] },
    { name: "RBL Bank", patterns: ["rbl bank", "ratnakar"] },
    { name: "AU Small Finance Bank", patterns: ["au small finance bank", "au small finance"] },
    { name: "Ujjivan Small Finance Bank", patterns: ["ujjivan small finance bank", "ujjivan"] },
    { name: "Equitas Small Finance Bank", patterns: ["equitas small finance bank", "equitas"] },
    { name: "Jana Small Finance Bank", patterns: ["jana small finance bank", "jana"] },
    { name: "Bandhan Bank", patterns: ["bandhan bank"] },
    { name: "Airtel Payments Bank", patterns: ["airtel payments bank", "airtel"] },
    { name: "India Post Payments Bank", patterns: ["india post payments bank", "ippb", "india post"] },
  ];

  for (const bank of bankPatterns) {
    const matchCount = bank.patterns.filter((p) => sampleText.includes(p)).length;
    if (matchCount > 0) {
      const confidence = Math.min(0.5 + matchCount * 0.2, 0.95);
      return { name: bank.name, confidence };
    }
  }

  return { name: "Unknown / Generic Bank Statement", confidence: 0 };
};

// Export detectFileType at top level for controller use
export { detectFileType };
export { detectPdfType };
export { detectBank };
