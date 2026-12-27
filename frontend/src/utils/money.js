const DECIMAL_RUPEES_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

export function normalizeDecimalRupees(value) {
  if (value === null || value === undefined) {
    return "0.00";
  }

  const text = String(value).trim();
  const match = DECIMAL_RUPEES_PATTERN.exec(text);

  if (!match) {
    return "0.00";
  }

  const negative = match[1] === "-";
  const rupees = match[2].replace(/^0+(?=\d)/, "");
  const fraction = (match[3] || "").slice(0, 2).padEnd(2, "0");
  const isZero = /^0+$/.test(rupees) && /^0+$/.test(fraction);

  return `${negative && !isZero ? "-" : ""}${rupees}.${fraction}`;
}

export function decimalRupeesToPaise(value) {
  const normalized = normalizeDecimalRupees(value);
  const negative = normalized.startsWith("-");
  const [rupees, fraction] = (negative ? normalized.slice(1) : normalized).split(".");
  const paise = BigInt(rupees) * 100n + BigInt(fraction);

  return negative ? -paise : paise;
}

export function getDecimalRupeeTone(value) {
  const paise = decimalRupeesToPaise(value);

  if (paise > 0n) {
    return "positive";
  }

  if (paise < 0n) {
    return "negative";
  }

  return "zero";
}

function groupIndianInteger(digits) {
  if (digits.length <= 3) {
    return digits;
  }

  const lastThree = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const groups = [];

  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }

  if (rest.length > 0) {
    groups.unshift(rest);
  }

  return `${groups.join(",")},${lastThree}`;
}

export function formatCurrencyFromRupees(value) {
  const normalized = normalizeDecimalRupees(value);
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [rupees, fraction] = unsigned.split(".");
  const sign = negative ? "-" : "";

  return `${sign}₹${groupIndianInteger(rupees)}.${fraction}`;
}
