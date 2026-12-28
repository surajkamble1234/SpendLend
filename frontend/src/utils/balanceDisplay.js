export function buildBalanceNameMap(balances) {
  const names = new Map();
  if (!Array.isArray(balances)) {
    return names;
  }

  for (const balance of balances) {
    if (!balance || balance.userId === undefined || balance.userId === null) {
      continue;
    }
    const userId = Number(balance.userId);
    const name = typeof balance.name === "string" && balance.name.trim()
      ? balance.name.trim()
      : `User ${userId}`;
    names.set(userId, name);
  }

  return names;
}

export function getBalanceDisplayName(names, userId) {
  const normalizedId = Number(userId);
  return names.get(normalizedId) || `User ${normalizedId}`;
}
