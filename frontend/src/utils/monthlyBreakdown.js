const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function formatMonthKey(value) {
  const match = typeof value === "string" ? MONTH_KEY_PATTERN.exec(value) : null;
  if (!match) {
    return "";
  }

  return `${MONTH_NAMES[Number(match[2]) - 1]} ${match[1]}`;
}

export function getMonthlyBreakdownRows(report) {
  const source = report && Array.isArray(report.monthly_breakdown)
    ? report.monthly_breakdown
    : [];

  return source
    .filter(
      (row) =>
        row &&
        typeof row === "object" &&
        typeof row.month === "string" &&
        MONTH_KEY_PATTERN.test(row.month)
    )
    .map((row) => ({
      monthKey: row.month,
      month: formatMonthKey(row.month),
      income: row.income,
      expense: row.expense,
      net: row.net,
    }))
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}
