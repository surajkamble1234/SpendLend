import dotenv from "dotenv";
import mysql from "mysql2/promise";
import { buildDbSslConfig } from "../../config/dbSsl.js";

const REQUIRED = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];

export function buildMigrationConnectionConfig(env = process.env) {
  const ssl = buildDbSslConfig(env);

  return {
    host: env.DB_HOST,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    port: env.DB_PORT ? Number(env.DB_PORT) : undefined,
    ...(ssl ? { ssl } : {}),
  };
}

export function loadMigrationEnv() {
  dotenv.config();
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  return buildMigrationConnectionConfig(process.env);
}

export function redactConfig(config) {
  return { host: config.host, user: config.user, database: config.database, port: config.port || 3306 };
}

export async function createMigrationConnection(config, deps = {}) {
  const createConnection = deps.createConnection || mysql.createConnection;
  const conn = await createConnection({
    host: config.host,
    user: config.user,
    password: config.password,
    database: config.database,
    port: config.port,
    ...(config.ssl ? { ssl: config.ssl } : {}),
    multipleStatements: false,
  });
  return conn;
}

export async function verifyConnection(conn, expectedDatabase) {
  const [dbRows] = await conn.execute("SELECT DATABASE() AS db_name");
  const dbName = dbRows[0] ? dbRows[0].db_name : null;
  if (!dbName) {
    throw new Error("No database selected. Check DB_NAME configuration.");
  }
  if (String(dbName).toLowerCase() !== String(expectedDatabase).toLowerCase()) {
    throw new Error(`Connected database mismatch: expected '${expectedDatabase}', got '${dbName}'`);
  }
  const [verRows] = await conn.execute("SELECT VERSION() AS mysql_version");
  const version = verRows[0] ? verRows[0].mysql_version : "unknown";
  return { dbName, version };
}

export async function acquireLock(conn, lockName, timeoutSeconds = 10) {
  const [rows] = await conn.execute("SELECT GET_LOCK(?, ?) AS got_lock", [lockName, timeoutSeconds]);
  const got = rows[0] ? rows[0].got_lock : null;
  if (got !== 1) {
    throw new Error(`Could not acquire migration lock '${lockName}' (GET_LOCK returned ${got}). Another migration may be running.`);
  }
}

export async function releaseLock(conn, lockName) {
  const [rows] = await conn.execute("SELECT RELEASE_LOCK(?) AS released", [lockName]);
  const released = rows[0] ? rows[0].released : null;
  if (released !== 1) {
    throw new Error(`Failed to release migration lock '${lockName}' (RELEASE_LOCK returned ${released})`);
  }
  return released;
}

export function migrationLockName(dbName) {
  return `spendlend_migrate:${dbName}`;
}
