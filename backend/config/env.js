export function getRequiredEnv(name) {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function validateEnv() {
  const required = ["DB_HOST", "DB_USER", "DB_NAME", "JWT_SECRET"];
  const missing = required.filter((name) => !process.env[name]);
  return missing;
}
