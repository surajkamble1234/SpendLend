import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { validateEnv } from "./env.js";
import { buildDbSslConfig } from "./dbSsl.js";

dotenv.config();

export function buildPoolConfig(env = process.env) {
  const ssl = buildDbSslConfig(env);

  return {
    host: env.DB_HOST,
    port: env.DB_PORT ? Number(env.DB_PORT) : undefined,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    ...(ssl ? { ssl } : {}),
  };
}

export function createDatabasePool(env = process.env, deps = {}) {
  const createPool = deps.createPool || mysql.createPool;
  const logger = deps.logger || console;
  const missingEnv = validateEnv(env);

  if (missingEnv.length > 0) {
    logger.error(`Missing required environment variables: ${missingEnv.join(", ")}`);
  }

  return createPool(buildPoolConfig(env));
}

const pool = createDatabasePool();

export async function checkDatabaseConnection(dbPool = pool, logger = console) {
  try {
    const connection = await dbPool.getConnection();
    logger.log("Database connected");
    connection.release();
    return true;
  } catch (err) {
    logger.error("Database connection failed:", err.message);
    return false;
  }
}

export default pool;
