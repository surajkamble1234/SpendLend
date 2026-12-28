export function parseTrustProxyHops(value) {
  const text = String(value ?? "").trim().toLowerCase();

  if (text === "" || text === "0" || text === "false") {
    return 0;
  }

  if (!/^\d+$/.test(text)) {
    return null;
  }

  const hops = Number(text);
  return Number.isSafeInteger(hops) && hops > 0 && hops <= 10 ? hops : null;
}
