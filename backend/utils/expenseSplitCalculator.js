export const parsePositiveInteger = (value) => {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value <= 0) {
      return null;
    }
    return value;
  }

  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return null;
  }

  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

export const parseMoneyToPaise = (value) => {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return null;
    }
    value = value.toString();
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const [rupeesText, paiseText = ""] = trimmed.split(".");
  const rupees = Number(rupeesText);
  const paise = Number(paiseText.padEnd(2, "0"));

  if (!Number.isSafeInteger(rupees) || !Number.isSafeInteger(paise)) {
    return null;
  }

  const totalPaise = rupees * 100 + paise;
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    return null;
  }

  return totalPaise;
};

export const formatPaiseToAmount = (paise) => (paise / 100).toFixed(2);

export const buildEqualSplits = (participantIds, totalPaise) => {
  const sortedIds = [...participantIds].sort((a, b) => a - b);

  if (totalPaise < sortedIds.length) {
    return {
      error: "Amount is too small to split equally among selected participants",
    };
  }

  const baseShare = Math.floor(totalPaise / sortedIds.length);
  const remainder = totalPaise % sortedIds.length;
  const splits = sortedIds.map((userId, index) => ({
    userId,
    shareAmount: formatPaiseToAmount(baseShare + (index < remainder ? 1 : 0)),
    sharePaise: baseShare + (index < remainder ? 1 : 0),
  }));

  if (splits.some((split) => split.sharePaise <= 0)) {
    return {
      error: "Amount is too small to split equally among selected participants",
    };
  }

  return { splits };
};

export const parseCustomSplits = (customSplits, participantIds, totalPaise) => {
  if (!Array.isArray(customSplits) || customSplits.length === 0) {
    return { error: "Custom splits are required when split method is custom" };
  }

  const participantSet = new Set(participantIds);
  const seen = new Set();
  const splits = [];
  let sumPaise = 0;

  for (const item of customSplits) {
    if (!item || typeof item !== "object") {
      return { error: "Each custom split must include a user id and amount" };
    }

    const userId = parsePositiveInteger(item.userId);
    if (userId === null) {
      return { error: "Each custom split must have a valid user id" };
    }

    if (!participantSet.has(userId)) {
      return { error: "Custom split users must match selected participants" };
    }

    if (seen.has(userId)) {
      return { error: "Custom splits must not contain duplicate users" };
    }

    const sharePaise = parseMoneyToPaise(item.amount);
    if (sharePaise === null) {
      return { error: "Each custom split amount must be greater than 0 and have at most 2 decimal places" };
    }

    seen.add(userId);
    sumPaise += sharePaise;
    splits.push({
      userId,
      shareAmount: formatPaiseToAmount(sharePaise),
      sharePaise,
    });
  }

  if (seen.size !== participantSet.size) {
    return { error: "A custom split amount is required for every selected participant" };
  }

  if (sumPaise !== totalPaise) {
    return { error: "Custom split amounts must equal the total expense amount" };
  }

  return { splits };
};
