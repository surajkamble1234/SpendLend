export function decimalToPaise(value) {
  const text = String(value ?? "0").trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);

  if (!match) {
    return 0;
  }

  const rupees = Number(match[2]);
  const paise = Number((match[3] || "").padEnd(2, "0"));
  const total = rupees * 100 + paise;

  return match[1] === "-" ? -total : total;
}

export function formatCurrencyFromPaise(amountPaise) {
  const numeric = Number(amountPaise);
  const safe = Number.isFinite(numeric) ? Math.trunc(numeric) : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const paise = String(abs % 100).padStart(2, "0");

  return `${sign}₹${rupees.toLocaleString("en-IN")}.${paise}`;
}

export function formatSignedCurrencyFromPaise(amountPaise) {
  const numeric = Number(amountPaise);
  const safe = Number.isFinite(numeric) ? Math.trunc(numeric) : 0;
  const sign = safe > 0 ? "+" : "";

  return `${sign}${formatCurrencyFromPaise(safe)}`;
}

export function formatDashboardDate(value) {
  if (!value) {
    return "-";
  }

  const datePart = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);

  if (match) {
    const date = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3])
    );
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function getCurrentMonthValue(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function computeDashboardMetrics({ currentUserId, groupBalances }) {
  const userId = Number(currentUserId);
  const hasUser = Number.isSafeInteger(userId) && userId > 0;
  const nameById = new Map();
  const settlements = [];
  let owePaise = 0;
  let owedPaise = 0;

  for (const entry of groupBalances || []) {
    const group = entry && entry.group ? entry.group : {};
    const data = entry && entry.data ? entry.data : {};
    const rows = Array.isArray(data.balances) ? data.balances : [];

    for (const row of rows) {
      const rowUserId = Number(row && row.userId);
      if (Number.isSafeInteger(rowUserId) && row && row.name) {
        nameById.set(rowUserId, String(row.name));
      }

      if (!hasUser || rowUserId !== userId) {
        continue;
      }

      const netPaise = decimalToPaise(row.netBalance);

      if (netPaise < 0) {
        owePaise += -netPaise;
      } else if (netPaise > 0) {
        owedPaise += netPaise;
      }
    }

    if (!hasUser) {
      continue;
    }

    const groupSettlements = Array.isArray(data.settlements)
      ? data.settlements
      : [];

    for (const settlement of groupSettlements) {
      const fromUserId = Number(settlement && settlement.fromUserId);
      const toUserId = Number(settlement && settlement.toUserId);

      if (fromUserId !== userId && toUserId !== userId) {
        continue;
      }

      settlements.push({
        fromUserId,
        toUserId,
        amountPaise: decimalToPaise(settlement.amount),
        groupId: group.id ?? data.groupId ?? null,
        groupName: group.name || "Group",
      });
    }
  }

  return { owePaise, owedPaise, settlements, nameById, hasUser };
}
