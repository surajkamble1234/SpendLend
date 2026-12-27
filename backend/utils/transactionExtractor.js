// Universal transaction extraction engine
// Works with text items extracted from PDF pages

const MAX_SAFE_PAISE = BigInt(Number.MAX_SAFE_INTEGER);

// Date pattern matchers
const DATE_PATTERNS = [
  // YYYY-MM-DD
  /^(\d{4})-(\d{2})-(\d{2})$/,
  // DD-MMM-YYYY (e.g., 01-Jan-2026)
  /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/,
  // DD/MM/YYYY or DD-MM-YYYY
  /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/,
  // MM/DD/YYYY
  /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/,
];

const MONTH_MAP = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

// Supports ungrouped, Western-grouped (1,234,567), and Indian-grouped (12,34,567) amounts.
const NUMBER_CORE_PATTERN = String.raw`(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)`;
const AMOUNT_PATTERN = new RegExp(
  `^([+-]?)(${NUMBER_CORE_PATTERN})(?:\\.(\\d{1,2}))?$`
);

const AMOUNT_WITH_OPTIONS_PATTERN = new RegExp(
  `^([+-])?\\s*(?:(?:₹|Rs\\.?|INR|\\$)\\s*)?(${NUMBER_CORE_PATTERN})(?:\\.(\\d{1,2}))?$`,
  'i'
);

// Reference patterns
const REFERENCE_PATTERNS = [
  /^(REF|UTR|TRX|TXN|REF NO|REFERENCE)\s*[:#]?\s*(\S+)/i,
  /^(UPI)\s*[:#]?\s*(\S+)/i,
];

// Header keywords that indicate non-transaction rows
const HEADER_KEYWORDS = [
  'date', 'description', 'narration', 'particulars', 'remarks',
  'debit', 'withdrawal', 'dr',
  'credit', 'deposit', 'cr',
  'amount', 'transaction amount',
  'balance', 'closing balance',
  'reference', 'reference number', 'transaction id',
  'date', 'txn date', 'transaction date',
  'balance b/f', 'balance c/f', 'opening balance', 'closing balance',
  'page', 'page no', 'statement', 'account',
  'customer', 'name', 'address', 'phone', 'email',
  'ifsc', 'micr', 'branch', 'account number',
  'sr.', 's.no', 'sno', 'sl. no', 'serial',
];

const isHeaderText = (text) => {
  const lower = text.trim().toLowerCase();
  return HEADER_KEYWORDS.some(kw => lower === kw || lower.includes(kw));
};

const parseDateValue = (value) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return { date: null, error: 'MISSING_DATE' };
  }

  const trimmed = value.trim();

  // YYYY-MM-DD
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return { date: trimmed, error: null };
    }
    return { date: null, error: 'INVALID_DATE' };
  }

  // DD-MMM-YYYY
  const monMatch = trimmed.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (monMatch) {
    const day = Number(monMatch[1]);
    const monthName = monMatch[2].toLowerCase();
    const month = MONTH_MAP[monthName];
    const year = Number(monMatch[3]);
    if (month === undefined) {
      return { date: null, error: 'INVALID_DATE' };
    }
    const date = new Date(Date.UTC(year, month, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return { date: `${year}-${mm}-${dd}`, error: null };
    }
    return { date: null, error: 'INVALID_DATE' };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);

    if (day <= 12 && month <= 12) {
      return { date: null, error: 'AMBIGUOUS_DATE' };
    }

    let parsed;
    if (day > 12) {
      parsed = new Date(Date.UTC(year, month - 1, day));
    } else if (month > 12) {
      parsed = new Date(Date.UTC(year, day - 1, month));
    } else {
      return { date: null, error: 'AMBIGUOUS_DATE' };
    }

    if (parsed.getUTCFullYear() === year && parsed.getUTCMonth() === (day > 12 ? month - 1 : day - 1) && parsed.getUTCDate() === (day > 12 ? day : month)) {
      const mm = String((day > 12 ? month : day)).padStart(2, '0');
      const dd = String((day > 12 ? day : month)).padStart(2, '0');
      return { date: `${year}-${mm}-${dd}`, error: null };
    }
    return { date: null, error: 'INVALID_DATE' };
  }

  return { date: null, error: 'INVALID_DATE' };
};

const parseAmountComponents = (value) => {
  if (typeof value === 'undefined' || value === null) {
    return { error: 'MISSING_AMOUNT' };
  }

  const trimmed = String(value).trim();
  if (trimmed === '') {
    return { error: 'MISSING_AMOUNT' };
  }

  let body = trimmed;
  let parenthesized = false;

  // Parentheses denote a debit/negative amount: (1,200.50)
  if (body.startsWith('(') && body.endsWith(')')) {
    parenthesized = true;
    body = body.slice(1, -1).trim();
    if (body === '' || /^[+-]/.test(body)) {
      return { error: 'INVALID_AMOUNT' };
    }
  }

  const amountMatch = body.match(AMOUNT_WITH_OPTIONS_PATTERN);
  if (!amountMatch) {
    return { error: 'INVALID_AMOUNT' };
  }

  const sign = parenthesized || amountMatch[1] === '-' ? -1 : 1;

  return {
    error: null,
    sign,
    integerDigits: amountMatch[2].replace(/,/g, ''),
    fractionDigits: amountMatch[3] || null,
  };
};

const parseAmountValue = (value) => {
  const components = parseAmountComponents(value);
  if (components.error) {
    return { paise: null, error: components.error };
  }

  const rupees = BigInt(components.integerDigits);
  const paisePart = components.fractionDigits
    ? BigInt(components.fractionDigits.padEnd(2, '0'))
    : BigInt(0);
  const totalPaise = rupees * BigInt(100) + paisePart;

  if (totalPaise === BigInt(0) || totalPaise > MAX_SAFE_PAISE) {
    return { paise: null, error: 'INVALID_AMOUNT' };
  }

  return {
    paise: Number(totalPaise),
    type: components.sign === -1 ? 'expense' : 'income',
    error: null,
    confidence: components.fractionDigits ? 1.0 : 0.95,
  };
};

const isAmountText = (text) => {
  if (typeof text !== 'string') return false;
  return parseAmountComponents(text).error === null;
};

const parseReference = (text) => {
  const trimmed = text.trim();
  for (const pattern of REFERENCE_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) {
      return match[2] || match[1];
    }
  }
  return null;
};

const isLikelyHeader = (text) => {
  return isHeaderText(text);
};

// Extract reference number from text (standalone REF:, UPI:, etc.)
const extractReferenceFromText = (text) => {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  return parseReference(trimmed);
};

export {
  MAX_SAFE_PAISE,
  parseDateValue,
  parseAmountValue,
  isAmountText,
  isLikelyHeader,
  extractReferenceFromText,
  DATE_PATTERNS,
  AMOUNT_PATTERN,
};
