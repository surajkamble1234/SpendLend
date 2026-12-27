import Papa from "papaparse";

const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_SAFE_PAISE = BigInt(Number.MAX_SAFE_INTEGER);

export { MAX_INPUT_BYTES };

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
  if (typeof header !== "string") {
    return "";
  }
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

const isAmbiguousDate = (day, month) => {
  return day <= 12 && month <= 12;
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

  // DD-MMM-YYYY (e.g., 01-Jan-2026)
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

    if (isAmbiguousDate(day, month)) {
      return { date: null, error: "AMBIGUOUS_DATE" };
    }

    let parsed;
    if (day > 12) {
      // Must be DD/MM/YYYY
      parsed = new Date(Date.UTC(year, month - 1, day));
    } else if (month > 12) {
      // Must be MM/DD/YYYY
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

  // Remove currency symbols and commas
  const cleaned = trimmed.replace(/[₹$,\s]/g, "");

  // Match optional sign, digits, optional decimal (1-2 places)
  const amountMatch = cleaned.match(/^([+-]?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!amountMatch) {
    return { paise: null, error: "INVALID_AMOUNT" };
  }

  const sign = amountMatch[1] === "-" ? -1 : 1;
  const rupees = BigInt(amountMatch[2]);
  const paisePart = amountMatch[3] ? BigInt(amountMatch[3].padEnd(2, "0")) : BigInt(0);
  const totalPaise = rupees * BigInt(100) + paisePart;

  if (totalPaise > MAX_SAFE_PAISE) {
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
  if (index === undefined || index === null) {
    return undefined;
  }
  return row[index];
};

const normalizeTransaction = (row, headerMap) => {
  const errors = [];
  const warnings = [];

  const dateResult = parseDateValue(getRowValue(row, headerMap, "date"));
  if (dateResult.error) {
    errors.push(dateResult.error);
  }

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

    const debitEmpty = debitValue === undefined || debitValue === null || String(debitValue).trim() === "";
    const creditEmpty = creditValue === undefined || creditValue === null || String(creditValue).trim() === "";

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
    if (balanceValue !== undefined && balanceValue !== null && String(balanceValue).trim() !== "") {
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
    description: typeof description === "string" ? description.trim() : null,
    amountPaise,
    type,
    balancePaise,
    bankReference: typeof bankReference === "string" ? bankReference.trim() || null : null,
    errors,
    warnings,
  };
};

export const parseCsv = (csvString) => {
  const errors = [];
  const warnings = [];
  const rows = [];

  if (typeof csvString !== "string" || csvString.length === 0) {
    errors.push("MALFORMED_CSV");
    return { rows, errors, warnings };
  }

  if (Buffer.isBuffer(csvString)) {
    csvString = csvString.toString("utf8");
  }

  if (Buffer.byteLength(csvString, "utf8") > MAX_INPUT_BYTES) {
    errors.push("MALFORMED_CSV");
    return { rows, errors, warnings };
  }

  // Strip UTF-8 BOM
  const cleaned = csvString.replace(/^\uFEFF/, "");

  if (cleaned.trim() === "") {
    errors.push("MALFORMED_CSV");
    return { rows, errors, warnings };
  }

  let parseResult;
  try {
    parseResult = Papa.parse(cleaned, {
      header: false,
      skipEmptyLines: false,
      quotes: true,
      escapeChar: '"',
    });
  } catch (parseError) {
    errors.push("MALFORMED_CSV");
    return { rows, errors, warnings };
  }

  if (parseResult.errors && parseResult.errors.length > 0) {
    errors.push("MALFORMED_CSV");
    return { rows, errors, warnings };
  }

  const data = parseResult.data;
  if (!Array.isArray(data) || data.length === 0) {
    errors.push("MALFORMED_CSV");
    return { rows, errors, warnings };
  }

  // First row is headers
  const headerRow = data[0];
  if (!Array.isArray(headerRow) || headerRow.length === 0) {
    errors.push("INVALID_HEADER");
    return { rows, errors, warnings };
  }

  const headerMap = buildHeaderMap(headerRow);

  if (!hasRequiredHeaders(headerMap)) {
    errors.push("INVALID_HEADER");
    return { rows, errors, warnings };
  }

  // Check for duplicate canonical headers (marked as "DUPLICATE" in buildHeaderMap)
  const hasDuplicates = CANONICAL_FIELDS.some((canonical) => headerMap[canonical] === "DUPLICATE");
  if (hasDuplicates) {
    errors.push("INVALID_HEADER");
    return { rows, errors, warnings };
  }

  // Process data rows
  for (let i = 1; i < data.length; i++) {
    const row = data[i];

    // Skip empty rows
    if (!Array.isArray(row) || row.length === 0 || row.every((cell) => cell === undefined || cell === null || String(cell).trim() === "")) {
      continue;
    }

    const normalized = normalizeTransaction(row, headerMap);
    rows.push({
      rowNumber: i + 1,
      ...normalized,
    });
  }

  return { rows, errors, warnings };
};

export const __testables = {
  MAX_INPUT_BYTES,
  HEADER_ALIASES,
  normalizeHeader,
  buildHeaderMap,
  parseDateValue,
  parseAmountValue,
  normalizeTransaction,
  isAmbiguousDate,
};
