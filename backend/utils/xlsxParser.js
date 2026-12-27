import * as xlsx from "../node_modules/xlsx/xlsx.js";

const MAX_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_WORKSHEET_ROWS = 1000000;
const MAX_WORKSHEET_COLS = 20;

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

const parseDateValue = (value) => {
  if (typeof value !== "string" || value.trim() === "") {
    return { date: null, error: "MISSING_DATE" };
  }
  const trimmed = value.trim();

  // YYYY-MM-DD
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) {
      return { date: trimmed, error: null };
    }
    return { date: null, error: "INVALID_DATE" };
  }

  // DD-MMM-YYYY
  const monMatch = trimmed.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (monMatch) {
    const day = Number(monMatch[1]);
    const monthName = monMatch[2].toLowerCase();
    const monthMap = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
    };
    const month = monthMap[monthName];
    const year = Number(monMatch[3]);
    if (month === undefined) {
      return { date: null, error: "INVALID_DATE" };
    }
    const date = new Date(Date.UTC(year, month, day));
    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month &&
      date.getUTCDate() === day
    ) {
      const mm = String(month + 1).padStart(2, "0");
      const dd = String(day).padStart(2, "0");
      return { date: `${year}-${mm}-${dd}`, error: null };
    }
    return { date: null, error: "INVALID_DATE" };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);

    if (day <= 12 && month <= 12) {
      return { date: null, error: "AMBIGUOUS_DATE" };
    }

    let parsed;
    if (day > 12) {
      parsed = new Date(Date.UTC(year, month - 1, day));
    } else if (month > 12) {
      parsed = new Date(Date.UTC(year, day - 1, month));
    } else {
      return { date: null, error: "AMBIGUOUS_DATE" };
    }

    if (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === (day > 12 ? month - 1 : day - 1) &&
      parsed.getUTCDate() === (day > 12 ? day : month)
    ) {
      const mm = String((day > 12 ? month : day)).padStart(2, "0");
      const dd = String((day > 12 ? day : month)).padStart(2, "0");
      return { date: `${year}-${mm}-${dd}`, error: null };
    }
    return { date: null, error: "INVALID_DATE" };
  }

  return { date: null, error: "INVALID_DATE" };
};

const parseAmountValue = (value) => {
  if (typeof value === "undefined" || value === null || value === "") {
    return { paise: null, error: "MISSING_AMOUNT" };
  }
  const trimmed = String(value).trim();
  if (trimmed === "") {
    return { paise: null, error: "MISSING_AMOUNT" };
  }
  const cleaned = trimmed.replace(/[₹$,\s]/g, "");

  const amountMatch = cleaned.match(/^([+-]?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!amountMatch) {
    return { paise: null, error: "INVALID_AMOUNT" };
  }

  const sign = amountMatch[1] === "-" ? -1 : 1;
  const rupees = BigInt(amountMatch[2]);
  const paisePart = amountMatch[3] ? BigInt(amountMatch[3].padEnd(2, "0")) : BigInt(0);
  const totalPaise = rupees * BigInt(100) + paisePart;

  if (totalPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { paise: null, error: "INVALID_AMOUNT" };
  }

  if (totalPaise === BigInt(0)) {
    return { paise: null, error: "INVALID_AMOUNT" };
  }

  return {
    paise: Number(totalPaise),
    type: sign === -1 ? "expense" : "income",
    error: null,
  };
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
  if (buffer.length < 3) return null;

  // Check for PDF (%PDF-)
  if (buffer.toString("utf8", 0, 3) === "%PDF") return "pdf";

  // Check for ZIP / XLSX (PK signature at offset 0)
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

// Try to read a workbook with SheetJS, returning null on failure
const tryReadWorkbook = (buffer) => {
  try {
    const wb = xlsx.read(buffer, { type: "buffer" });
    if (!wb || !wb.Sheets) return null;
    return wb;
  } catch (e) {
    return null;
  }
};

// Parse XLSX buffer
const parseXLSX = (buffer) => {
  const errors = [];
  const warnings = [];
  const rows = [];

  if (buffer.length === 0) {
    errors.push("EMPTY_WORKBOOK");
    return { rows, errors, warnings };
  }

  if (buffer.length > MAX_INPUT_BYTES) {
    errors.push("FILE_TOO_LARGE");
    return { rows, errors, warnings };
  }

  const workbook = tryReadWorkbook(buffer);
  if (!workbook) {
    errors.push("INVALID_XLSX");
    return { rows, errors, warnings };
  }

  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    warnings.push("EMPTY_WORKBOOK");
    return { rows, errors, warnings };
  }

  // Process first worksheet only (preview)
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];

    const rawData = xlsx.utils.sheet_to_json(sheet, {
      header: 1,
      blankrows: false,
      defval: "",
    });

    if (rawData.length === 0) continue;

    const headerRow = rawData[0];
    if (!Array.isArray(headerRow) || headerRow.length === 0) {
      errors.push("INVALID_HEADER");
      return { rows, errors, warnings };
    }

    const headerMap = buildHeaderMap(headerRow);

    if (!hasRequiredHeaders(headerMap)) {
      errors.push("INVALID_HEADER");
      return { rows, errors, warnings };
    }

    const hasDuplicates = CANONICAL_FIELDS.some(
      (canonical) => headerMap[canonical] === "DUPLICATE"
    );
    if (hasDuplicates) {
      errors.push("INVALID_HEADER");
      return { rows, errors, warnings };
    }

    for (let i = 1; i < rawData.length; i++) {
      const row = rawData[i];

      // Skip empty rows
      const isEmpty =
        row.length === 0 ||
        row.every(
          (cell) => cell === undefined || cell === null || String(cell).trim() === ""
        );
      if (isEmpty) continue;

      // Row limit
      if (i >= MAX_WORKSHEET_ROWS) {
        warnings.push("ROW_LIMIT_EXCEEDED");
        break;
      }

      // Column limit
      let processedRow = row;
      if (row.length > MAX_WORKSHEET_COLS) {
        warnings.push("COLUMN_LIMIT_EXCEEDED");
        processedRow = row.slice(0, MAX_WORKSHEET_COLS);
      }

      const normalized = normalizeTransaction(processedRow, headerMap);
      rows.push({
        rowNumber: i + 1,
        ...normalized,
      });
    }
    break; // Only first worksheet for preview
  }

  return { rows, errors, warnings };
};

// Parse XLS (OLE2) buffer
const parseXLS = (buffer) => {
  const errors = [];
  const warnings = [];
  const rows = [];

  if (buffer.length === 0) {
    errors.push("EMPTY_WORKBOOK");
    return { rows, errors, warnings };
  }

  if (buffer.length > MAX_INPUT_BYTES) {
    errors.push("FILE_TOO_LARGE");
    return { rows, errors, warnings };
  }

  // Verify OLE2 signature
  if (
    !(buffer[0] === 0xD0 && buffer[1] === 0xCF && buffer[2] === 0x11 && buffer[3] === 0xEA)
  ) {
    errors.push("INVALID_FILE_SIGNATURE");
    return { rows, errors, warnings };
  }

  const workbook = tryReadWorkbook(buffer);
  if (!workbook) {
    errors.push("UNSUPPORTED_FORMAT");
    warnings.push("XLS parsing failed - may require additional dependencies");
    return { rows, errors, warnings };
  }

  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    warnings.push("EMPTY_WORKBOOK");
    return { rows, errors, warnings };
  }

  // Process first worksheet
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];

    const rawData = xlsx.utils.sheet_to_json(sheet, {
      header: 1,
      blankrows: false,
      defval: "",
    });

    if (rawData.length === 0) continue;

    const headerRow = rawData[0];
    if (!Array.isArray(headerRow) || headerRow.length === 0) {
      errors.push("INVALID_HEADER");
      return { rows, errors, warnings };
    }

    const headerMap = buildHeaderMap(headerRow);

    if (!hasRequiredHeaders(headerMap)) {
      errors.push("INVALID_HEADER");
      return { rows, errors, warnings };
    }

    const hasDuplicates = CANONICAL_FIELDS.some(
      (canonical) => headerMap[canonical] === "DUPLICATE"
    );
    if (hasDuplicates) {
      errors.push("INVALID_HEADER");
      return { rows, errors, warnings };
    }

    for (let i = 1; i < rawData.length; i++) {
      const row = rawData[i];

      const isEmpty =
        row.length === 0 ||
        row.every(
          (cell) => cell === undefined || cell === null || String(cell).trim() === ""
        );
      if (isEmpty) continue;

      if (i >= MAX_WORKSHEET_ROWS) {
        warnings.push("ROW_LIMIT_EXCEEDED");
        break;
      }

      if (row.length > MAX_WORKSHEET_COLS) {
        warnings.push("COLUMN_LIMIT_EXCEEDED");
        // @ts-ignore
        row.length = MAX_WORKSHEET_COLS;
      }

      const normalized = normalizeTransaction(row, headerMap);
      rows.push({
        rowNumber: i + 1,
        ...normalized,
      });
    }
    break;
  }

  return { rows, errors, warnings };
};

// Main parse function - dispatches based on file signature
export const parseXLSXBuffer = (buffer) => {
  // Input validation
  if (!Buffer.isBuffer(buffer)) {
    return { rows: [], errors: ["INVALID_INPUT"], warnings: [] };
  }

  if (buffer.length === 0) {
    return { rows: [], errors: ["EMPTY_WORKBOOK"], warnings: [] };
  }

  if (buffer.length > MAX_INPUT_BYTES) {
    return { rows: [], errors: ["FILE_TOO_LARGE"], warnings: [] };
  }

  const fileType = detectFileType(buffer);

  switch (fileType) {
    case "pdf":
      return { rows: [], errors: ["INVALID_FILE_TYPE"], warnings: [] };
    case "xls":
      return parseXLS(buffer);
    case "xlsx":
      try {
        return parseXLSX(buffer);
      } catch (e) {
        return { rows: [], errors: ["INVALID_FILE_SIGNATURE"], warnings: [] };
      }
    default:
      return { rows: [], errors: ["UNSUPPORTED_FORMAT"], warnings: [] };
  }
};

// Export test utilities
export const __testables = {
  HEADER_ALIASES,
  normalizeHeader,
  buildHeaderMap,
  parseDateValue,
  parseAmountValue,
  normalizeTransaction,
  detectFileType,
};