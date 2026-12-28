function normalizeCa(value) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  // Allow PEM passed via env vars where newlines are escaped as \n.
  return trimmed.includes("\\n") ? trimmed.replace(/\\n/g, "\n") : trimmed;
}

export function buildDbSslConfig(env = process.env) {
  const sslEnabled = String(env.DB_SSL ?? "").trim().toLowerCase() === "true";

  if (!sslEnabled) {
    return undefined;
  }

  const ssl = {
    minVersion: "TLSv1.2",
    rejectUnauthorized: true,
    // mysql2 disables hostname verification by default; enable it so DB_HOST
    // must match the server certificate (prevents MITM with a valid-but-wrong cert).
    verifyIdentity: true,
  };

  const ca = normalizeCa(env.DB_SSL_CA);
  if (ca) {
    ssl.ca = ca;
  }

  return ssl;
}
