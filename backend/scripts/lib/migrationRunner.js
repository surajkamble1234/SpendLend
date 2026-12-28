import { createHash } from "node:crypto";
import path from "node:path";
import { discoverMigrationFiles, loadMigrationStatements, migrationsDir } from "./migrationSql.js";
import { acquireLock, createMigrationConnection, loadMigrationEnv, migrationLockName, redactConfig, releaseLock, verifyConnection } from "./migrationDb.js";

const MIGRATIONS_TABLE = "schema_migrations";
const CHECKSUM_RE = /^[a-f0-9]{64}$/i;
const ALLOWED_STATUSES = new Set(["started", "applied", "failed"]);
const TRACKING_TABLE_ALLOWED = new Set([MIGRATIONS_TABLE]);

// Stage 7D.2a: hardcoded baseline adoption source-of-truth (001-003 only).
// Pinned constants verified from actual migration files; runtime checksums may only be compared to these.
const BASELINE_001_003_FILENAMES = Object.freeze([
  "001_create_users_table.sql",
  "002_create_group_tables.sql",
  "003_create_expense_tables.sql",
]);
const PINNED_BASELINE_001_003_CHECKSUMS = Object.freeze({
  "001_create_users_table.sql": "41487b660bef9cd8bffbc87053f07f5208002dc8893977e7df846273a96bbe2f",
  "002_create_group_tables.sql": "8dbaabbe2da7d85496a74312a5335efabe41f276ef9a34b6a1c4eb4ec64dd19d",
  "003_create_expense_tables.sql": "4212460b393d851aaa687207f9d8180b6abbc2220c4cf7edec67abdfd2af9478",
});
const BASELINE_001_003_EXPECTED_TABLES = Object.freeze(["expense_splits", "expenses", "group_members", "spend_groups", "users"]);
const TARGETED_MIGRATION_CHECKSUMS = Object.freeze({
  "004_create_payment_tables.sql": "eed09f4d28832d5d6f0a09f2b3f93967c4f5831382be83667730e3b7e8f9c062",
  "005_create_personal_finance_tables.sql": "8841ff0f549de68bd42e42fe73767bdab7ab4efda910739cfa1cf9180057fdcd",
});

const EXPECTED_TRACKING_COLUMNS = {
  id: { dataType: "bigint", columnType: "bigint unsigned", nullable: false, columnKey: "PRI", extraIncludes: "auto_increment" },
  filename: { dataType: "varchar", columnType: "varchar(255)", nullable: false, columnKey: "UNI" },
  checksum: { dataType: "char", columnType: "char(64)", nullable: false },
  status: { dataType: "enum", columnType: "enum('started','applied','failed')", nullable: false },
  started_at: { dataType: "timestamp", columnType: "timestamp", nullable: false, default: "CURRENT_TIMESTAMP" },
  applied_at: { dataType: "timestamp", columnType: "timestamp", nullable: true },
  finished_at: { dataType: "timestamp", columnType: "timestamp", nullable: true },
  execution_time_ms: { dataType: "int", columnType: "int unsigned", nullable: true },
  error_message: { dataType: "text", columnType: "text", nullable: true },
};

const CANONICAL_SCHEMA_MIGRATIONS_DDL = `
CREATE TABLE \`${MIGRATIONS_TABLE}\` (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  filename VARCHAR(255) NOT NULL,
  checksum CHAR(64) NOT NULL,
  status ENUM('started','applied','failed') NOT NULL,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  applied_at TIMESTAMP NULL DEFAULT NULL,
  finished_at TIMESTAMP NULL DEFAULT NULL,
  execution_time_ms INT UNSIGNED NULL DEFAULT NULL,
  error_message TEXT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_schema_migrations_filename (filename)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function validateMigrationManifest(manifest, filename) {
  const issues = [];
  if (!isPlainObject(manifest)) {
    issues.push(`Schema manifest for ${filename} is missing or malformed (expected an object).`);
    return issues;
  }
  if (!isPlainObject(manifest.tables) || Object.keys(manifest.tables).length === 0) {
    issues.push(`Schema manifest for ${filename} is malformed (missing non-empty tables definition).`);
    return issues;
  }
  for (const [tableName, tableDef] of Object.entries(manifest.tables)) {
    if (!tableName || !isPlainObject(tableDef)) {
      issues.push(`Schema manifest for ${filename} is malformed (invalid table definition for '${tableName}').`);
      continue;
    }
    if (!isPlainObject(tableDef.columns) || Object.keys(tableDef.columns).length === 0) {
      issues.push(`Schema manifest for ${filename} is malformed (table '${tableName}' missing columns definition).`);
    }
    if (!isPlainObject(tableDef.indexes)) {
      issues.push(`Schema manifest for ${filename} is malformed (table '${tableName}' missing indexes definition).`);
    }
    if (!Array.isArray(tableDef.foreignKeys)) {
      issues.push(`Schema manifest for ${filename} is malformed (table '${tableName}' missing foreignKeys definition).`);
    }
    if (!Array.isArray(tableDef.checks)) {
      issues.push(`Schema manifest for ${filename} is malformed (table '${tableName}' missing checks definition).`);
    }
  }
  return issues;
}

function collectManifestPreflightIssues(discovered) {
  const issues = [];
  for (const migration of discovered) {
    const filename = migration.filename;
    if (!Object.prototype.hasOwnProperty.call(EXPECTED_SCHEMA_BY_FILE, filename)) {
      issues.push({ type: "missing_schema_manifest", filename, message: `Missing schema manifest for discovered migration ${filename}. Add an expected schema manifest before execution.` });
      continue;
    }
    const manifest = EXPECTED_SCHEMA_BY_FILE[filename];
    for (const msg of validateMigrationManifest(manifest, filename)) {
      issues.push({ type: "invalid_schema_manifest", filename, message: msg });
    }
  }
  return issues;
}

const EXPECTED_SCHEMA_BY_FILE = {
  "001_create_users_table.sql": {
    tables: {
      users: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "int", columnType: "int", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          name: { dataType: "varchar", columnType: "varchar(100)", nullable: false },
          email: { dataType: "varchar", columnType: "varchar(200)", nullable: true, columnKey: "UNI" },
          password: { dataType: "varchar", columnType: "varchar(255)", nullable: false },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
          updated_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP", extraIncludes: "on update CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: { PRIMARY: { unique: true, columns: ["id"] }, email: { unique: true, columns: ["email"] } },
        foreignKeys: [],
        checks: [],
      },
    },
  },
  "002_create_group_tables.sql": {
    tables: {
      spend_groups: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "int", columnType: "int", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          name: { dataType: "varchar", columnType: "varchar(100)", nullable: false },
          description: { dataType: "varchar", columnType: "varchar(255)", nullable: true },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
          updated_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP", extraIncludes: "on update CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: { PRIMARY: { unique: true, columns: ["id"] } },
        foreignKeys: [],
        checks: [],
      },
      group_members: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "int", columnType: "int", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          group_id: { dataType: "int", columnType: "int", nullable: false },
          user_id: { dataType: "int", columnType: "int", nullable: false },
          role: { dataType: "enum", columnType: "enum('owner','member')", nullable: false, default: "member" },
          joined_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: {
          PRIMARY: { unique: true, columns: ["id"] },
          uniq_group_member: { unique: true, columns: ["group_id", "user_id"] },
          idx_group_members_user: { unique: false, columns: ["user_id"] },
        },
        foreignKeys: [
          { name: "fk_group_members_group", column: "group_id", refTable: "spend_groups", refColumn: "id", deleteRule: "CASCADE" },
          { name: "fk_group_members_user", column: "user_id", refTable: "users", refColumn: "id", deleteRule: "CASCADE" },
        ],
        checks: [],
      },
    },
  },
  "003_create_expense_tables.sql": {
    tables: {
      expenses: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "int", columnType: "int", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          group_id: { dataType: "int", columnType: "int", nullable: false },
          paid_by_user_id: { dataType: "int", columnType: "int", nullable: false },
          created_by_user_id: { dataType: "int", columnType: "int", nullable: false },
          title: { dataType: "varchar", columnType: "varchar(150)", nullable: false },
          description: { dataType: "varchar", columnType: "varchar(255)", nullable: true },
          amount: { dataType: "decimal", columnType: "decimal(10,2)", nullable: false },
          category: { dataType: "varchar", columnType: "varchar(50)", nullable: false },
          expense_date: { dataType: "date", columnType: "date", nullable: false },
          split_method: { dataType: "enum", columnType: "enum('equal','custom')", nullable: false },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
          updated_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP", extraIncludes: "on update CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: {
          PRIMARY: { unique: true, columns: ["id"] },
          idx_expenses_group_date: { unique: false, columns: ["group_id", "expense_date"] },
          idx_expenses_group_created: { unique: false, columns: ["group_id", "created_at"] },
          idx_expenses_paid_by: { unique: false, columns: ["paid_by_user_id"] },
          idx_expenses_created_by: { unique: false, columns: ["created_by_user_id"] },
        },
        foreignKeys: [
          { name: "fk_expenses_created_by", column: "created_by_user_id", refTable: "users", refColumn: "id", deleteRule: "RESTRICT" },
          { name: "fk_expenses_group", column: "group_id", refTable: "spend_groups", refColumn: "id", deleteRule: "CASCADE" },
          { name: "fk_expenses_paid_by", column: "paid_by_user_id", refTable: "users", refColumn: "id", deleteRule: "RESTRICT" },
        ],
        checks: [{ name: "chk_expenses_amount_positive", clauseContains: "`amount` > 0" }],
      },
      expense_splits: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "int", columnType: "int", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          expense_id: { dataType: "int", columnType: "int", nullable: false },
          user_id: { dataType: "int", columnType: "int", nullable: false },
          share_amount: { dataType: "decimal", columnType: "decimal(10,2)", nullable: false },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: {
          PRIMARY: { unique: true, columns: ["id"] },
          uniq_expense_split_user: { unique: true, columns: ["expense_id", "user_id"] },
          idx_expense_splits_user: { unique: false, columns: ["user_id"] },
        },
        foreignKeys: [
          { name: "fk_expense_splits_expense", column: "expense_id", refTable: "expenses", refColumn: "id", deleteRule: "CASCADE" },
          { name: "fk_expense_splits_user", column: "user_id", refTable: "users", refColumn: "id", deleteRule: "RESTRICT" },
        ],
        checks: [{ name: "chk_expense_splits_share_positive", clauseContains: "`share_amount` > 0" }],
      },
    },
  },
  "004_create_payment_tables.sql": {
    tables: {
      payments: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "int", columnType: "int", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          group_id: { dataType: "int", columnType: "int", nullable: false },
          payer_user_id: { dataType: "int", columnType: "int", nullable: false },
          receiver_user_id: { dataType: "int", columnType: "int", nullable: false },
          amount_paise: { dataType: "bigint", columnType: "bigint unsigned", nullable: false },
          payment_date: { dataType: "date", columnType: "date", nullable: false },
          payment_method: { dataType: "enum", columnType: "enum('cash','upi','bank_transfer','card','other')", nullable: false },
          note: { dataType: "varchar", columnType: "varchar(255)", nullable: true },
          client_reference: { dataType: "varchar", columnType: "varchar(100)", nullable: true, columnKey: "UNI" },
          created_by_user_id: { dataType: "int", columnType: "int", nullable: false },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: {
          PRIMARY: { unique: true, columns: ["id"] },
          uniq_payments_client_reference: { unique: true, columns: ["client_reference"] },
          fk_payments_created_by: { unique: false, columns: ["created_by_user_id"] },
          idx_payments_group_date: { unique: false, columns: ["group_id", "payment_date"] },
          idx_payments_group_payer: { unique: false, columns: ["group_id", "payer_user_id"] },
          idx_payments_group_receiver: { unique: false, columns: ["group_id", "receiver_user_id"] },
          idx_payments_payer: { unique: false, columns: ["payer_user_id"] },
          idx_payments_receiver: { unique: false, columns: ["receiver_user_id"] },
        },
        foreignKeys: [
          { name: "fk_payments_group", column: "group_id", refTable: "spend_groups", refColumn: "id", deleteRule: "RESTRICT" },
          { name: "fk_payments_payer", column: "payer_user_id", refTable: "users", refColumn: "id", deleteRule: "RESTRICT" },
          { name: "fk_payments_receiver", column: "receiver_user_id", refTable: "users", refColumn: "id", deleteRule: "RESTRICT" },
          { name: "fk_payments_created_by", column: "created_by_user_id", refTable: "users", refColumn: "id", deleteRule: "RESTRICT" },
        ],
        checks: [
          { name: "chk_payments_amount_positive", clauseContains: "`amount_paise` > 0" },
          { name: "chk_payments_amount_safe", clauseContains: "`amount_paise` <= 9007199254740991" },
        ],
      },
    },
  },
  "005_create_personal_finance_tables.sql": {
    tables: {
      personal_categories: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "bigint", columnType: "bigint unsigned", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          user_id: { dataType: "int", columnType: "int", nullable: false, columnKey: "MUL" },
          name: { dataType: "varchar", columnType: "varchar(50)", nullable: false },
          type: { dataType: "enum", columnType: "enum('income','expense')", nullable: false },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
          updated_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP", extraIncludes: "on update CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: {
          PRIMARY: { unique: true, columns: ["id"] },
          uniq_personal_categories_id_user_type: { unique: true, columns: ["id", "user_id", "type"] },
          uniq_personal_categories_user_type_name: { unique: true, columns: ["user_id", "type", "name"] },
          idx_personal_categories_user_type: { unique: false, columns: ["user_id", "type"] },
        },
        foreignKeys: [
          { name: "fk_personal_categories_user", columns: ["user_id"], refTable: "users", refColumns: ["id"], deleteRule: "RESTRICT" },
        ],
        checks: [],
      },
      personal_transactions: {
        engine: "InnoDB",
        tableCollation: "utf8mb4_0900_ai_ci",
        columns: {
          id: { dataType: "bigint", columnType: "bigint unsigned", nullable: false, extraIncludes: "auto_increment", columnKey: "PRI" },
          user_id: { dataType: "int", columnType: "int", nullable: false, columnKey: "MUL" },
          category_id: { dataType: "bigint", columnType: "bigint unsigned", nullable: true, columnKey: "MUL" },
          type: { dataType: "enum", columnType: "enum('income','expense')", nullable: false },
          amount_paise: { dataType: "bigint", columnType: "bigint unsigned", nullable: false },
          transaction_date: { dataType: "date", columnType: "date", nullable: false },
          description: { dataType: "varchar", columnType: "varchar(255)", nullable: true },
          payment_method: { dataType: "enum", columnType: "enum('cash','upi','bank_transfer','card','other')", nullable: true },
          note: { dataType: "varchar", columnType: "varchar(255)", nullable: true },
          created_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP" },
          updated_at: { dataType: "timestamp", columnType: "timestamp", nullable: true, default: "CURRENT_TIMESTAMP", extraIncludes: "on update CURRENT_TIMESTAMP" },
        },
        primaryKey: ["id"],
        indexes: {
          PRIMARY: { unique: true, columns: ["id"] },
          idx_personal_tx_user_date: { unique: false, columns: ["user_id", "transaction_date"] },
          idx_personal_tx_user_type_date: { unique: false, columns: ["user_id", "type", "transaction_date"] },
          idx_personal_tx_user_category_date: { unique: false, columns: ["user_id", "category_id", "transaction_date"] },
          idx_personal_tx_category_owner_type: { unique: false, columns: ["category_id", "user_id", "type"] },
        },
        foreignKeys: [
          { name: "fk_personal_tx_user", columns: ["user_id"], refTable: "users", refColumns: ["id"], deleteRule: "RESTRICT" },
          { name: "fk_personal_tx_category_owner_type", columns: ["category_id", "user_id", "type"], refTable: "personal_categories", refColumns: ["id", "user_id", "type"], deleteRule: "RESTRICT" },
        ],
        checks: [
          { name: "chk_personal_tx_amount_positive", clauseContains: "`amount_paise` > 0" },
          { name: "chk_personal_tx_amount_safe", clauseContains: "`amount_paise` <= 9007199254740991" },
        ],
      },
    },
  },
};

function nowMs() { return Date.now(); }
export function checksumBytes(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
export function isValidChecksum(value) { return typeof value === "string" && CHECKSUM_RE.test(value); }
function normalizeStatus(value) { return String(value || "").toLowerCase(); }

export function planMigrations(discovered, appliedRows) {
  const appliedByName = new Map();
  const issues = [];
  const plan = [];
  const discoveredNames = new Set(discovered.map((m) => m.filename));

  for (const row of appliedRows) {
    if (appliedByName.has(row.filename)) {
      issues.push({ type: "duplicate_tracking_row", filename: row.filename, message: `Duplicate migration tracking row for ${row.filename}` });
    } else {
      appliedByName.set(row.filename, row);
    }
    if (!discoveredNames.has(row.filename)) {
      issues.push({ type: "missing_file", filename: row.filename, message: `Tracked migration is missing from disk: ${row.filename}` });
    }
    if (!isValidChecksum(row.checksum)) {
      issues.push({ type: "invalid_checksum", filename: row.filename, message: `Invalid checksum format in tracking table for ${row.filename}` });
    }
    const status = normalizeStatus(row.status);
    if (!ALLOWED_STATUSES.has(status)) {
      issues.push({ type: "invalid_status", filename: row.filename, message: `Invalid migration status '${row.status}' for ${row.filename}` });
    } else if (status === "started") {
      issues.push({ type: "started_migration", filename: row.filename, message: `Migration ${row.filename} is marked as started (possibly interrupted). Manual recovery is required before retrying.` });
    } else if (status === "failed") {
      issues.push({ type: "failed_migration", filename: row.filename, message: `Migration ${row.filename} is marked as failed. Manual recovery is required; automatic rerun is blocked.` });
    }
  }

  for (const m of discovered) {
    if (!isValidChecksum(m.checksum)) {
      issues.push({ type: "invalid_checksum", filename: m.filename, message: `Invalid local checksum format for ${m.filename}` });
    }
    const row = appliedByName.get(m.filename);
    if (!row) {
      plan.push({ filename: m.filename, checksum: m.checksum, status: "pending" });
      continue;
    }
    const status = normalizeStatus(row.status);
    if (status !== "applied") {
      plan.push({ filename: m.filename, checksum: m.checksum, status, trackingStatus: status });
      continue;
    }
    if (String(row.checksum).toLowerCase() !== String(m.checksum).toLowerCase()) {
      issues.push({ type: "checksum_mismatch", filename: m.filename, message: `Checksum mismatch for ${m.filename}: applied=${row.checksum} current=${m.checksum}` });
      plan.push({ filename: m.filename, checksum: m.checksum, status: "checksum_mismatch", appliedChecksum: row.checksum });
    } else {
      plan.push({ filename: m.filename, checksum: m.checksum, status: "applied", appliedAt: row.applied_at || row.finished_at });
    }
  }

  const pending = plan.filter((p) => p.status === "pending");
  const applied = plan.filter((p) => p.status === "applied");
  const blocked = plan.filter((p) => ["started", "failed", "checksum_mismatch"].includes(p.status));
  return { plan, issues, pending, applied, blocked };
}

async function getAllUserTables(conn, dbName) {
  const [rows] = await conn.execute(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name`,
    [dbName]
  );
  return rows.map((r) => r.table_name || r.TABLE_NAME);
}

async function tableExists(conn, dbName, tableName) {
  const [rows] = await conn.execute(`SELECT 1 AS ok FROM information_schema.tables WHERE table_schema = ? AND table_name = ? LIMIT 1`, [dbName, tableName]);
  return rows.length > 0;
}

async function getColumns(conn, dbName, tableName) {
  const [rows] = await conn.execute(
    `SELECT COLUMN_NAME, DATA_TYPE, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA
     FROM information_schema.columns WHERE table_schema = ? AND table_name = ? ORDER BY ORDINAL_POSITION`,
    [dbName, tableName]
  );
  return rows;
}

async function getIndexes(conn, dbName, tableName) {
  const [rows] = await conn.execute(
    `SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
     FROM information_schema.statistics WHERE table_schema = ? AND table_name = ? ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
    [dbName, tableName]
  );
  const map = new Map();
  for (const r of rows) {
    const name = r.INDEX_NAME || r.index_name;
    if (!map.has(name)) map.set(name, { unique: Number(r.NON_UNIQUE) === 0, columns: [] });
    map.get(name).columns.push(r.COLUMN_NAME || r.column_name);
  }
  return map;
}

async function getForeignKeys(conn, dbName, tableName) {
  const [rows] = await conn.execute(
    `SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE
     FROM information_schema.key_column_usage k
     JOIN information_schema.referential_constraints rc
       ON rc.constraint_schema = k.constraint_schema AND rc.constraint_name = k.constraint_name AND rc.table_name = k.table_name
     WHERE k.table_schema = ? AND k.table_name = ? AND k.referenced_table_name IS NOT NULL
     ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION`,
    [dbName, tableName]
  );
  const grouped = new Map();
  for (const r of rows) {
    const name = r.CONSTRAINT_NAME;
    if (!grouped.has(name)) {
      grouped.set(name, {
        name,
        columns: [],
        refTable: r.REFERENCED_TABLE_NAME,
        refColumns: [],
        deleteRule: String(r.DELETE_RULE || "").toUpperCase(),
        updateRule: String(r.UPDATE_RULE || "").toUpperCase(),
      });
    }
    const fk = grouped.get(name);
    fk.columns.push(r.COLUMN_NAME);
    fk.refColumns.push(r.REFERENCED_COLUMN_NAME);
  }
  return [...grouped.values()];
}

async function getChecks(conn, dbName, tableName, expectedChecks = []) {
  const normalize = (value) => String(value ?? "");
  const toCheck = (r) => ({
    name: r.CONSTRAINT_NAME ?? r.constraint_name,
    clause: String(r.CHECK_CLAUSE ?? r.check_clause ?? ""),
  });

  // MySQL-compatible path: table_constraints carries table/type metadata, check_constraints carries clause.
  const [joinRows] = await conn.execute(
    `SELECT tc.CONSTRAINT_NAME, cc.CHECK_CLAUSE
     FROM information_schema.table_constraints tc
     JOIN information_schema.check_constraints cc
       ON tc.constraint_schema = cc.constraint_schema AND tc.constraint_name = cc.constraint_name
     WHERE tc.table_schema = ? AND tc.table_name = ? AND UPPER(tc.constraint_type) = 'CHECK'`,
    [dbName, tableName]
  );
  if (joinRows.length > 0) {
    return { checks: joinRows.map(toCheck), ownershipKnown: true };
  }

  // TiDB-compatible fallback (best effort): some engines expose TABLE_NAME on CHECK_CONSTRAINTS.
  // MySQL 8.0 does not, so this query is tried first and safely falls back on error.
  try {
    const [rows] = await conn.execute(
      `SELECT CONSTRAINT_NAME, CHECK_CLAUSE
       FROM information_schema.check_constraints
       WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ?`,
      [dbName, tableName]
    );
    if (rows.length > 0) {
      return { checks: rows.map(toCheck), ownershipKnown: true };
    }
  } catch {
    // CHECK_CONSTRAINTS.TABLE_NAME unavailable; fall through to schema-wide lookup.
  }

  // Schema-wide CHECK_CONSTRAINTS lookup uses only columns available on MySQL 8.0/TiDB.
  const [ccRows] = await conn.execute(
    `SELECT CONSTRAINT_NAME, CHECK_CLAUSE
     FROM information_schema.check_constraints
     WHERE CONSTRAINT_SCHEMA = ?`,
    [dbName]
  );
  const clauseByName = new Map(
    ccRows.map((r) => [normalize(r.CONSTRAINT_NAME ?? r.constraint_name).toLowerCase(), toCheck(r)])
  );

  // Table ownership is authoritative when table_constraints exposes CHECK rows for this table.
  const [tcRows] = await conn.execute(
    `SELECT CONSTRAINT_NAME
     FROM information_schema.table_constraints
     WHERE table_schema = ? AND table_name = ? AND UPPER(constraint_type) = 'CHECK'`,
    [dbName, tableName]
  );
  if (tcRows.length > 0) {
    return {
      checks: tcRows.map((r) => {
        const name = r.CONSTRAINT_NAME ?? r.constraint_name;
        const key = normalize(name).toLowerCase();
        const found = clauseByName.get(key);
        return found ? { name: found.name, clause: found.clause } : { name, clause: "" };
      }),
      ownershipKnown: true,
    };
  }

  // TiDB metadata shape fallback: TABLE_CONSTRAINTS may omit CHECK rows, so ownership cannot be
  // established from information_schema alone. Verify only expected CHECK names/clauses and do not
  // attribute unrelated schema CHECK constraints to this table.
  const checks = [];
  for (const spec of expectedChecks || []) {
    const key = normalize(spec.name).toLowerCase();
    const found = clauseByName.get(key);
    if (found) checks.push({ name: found.name, clause: found.clause });
  }
  return { checks, ownershipKnown: false };
}

async function getTableEngine(conn, dbName, tableName) {
  const [rows] = await conn.execute(`SELECT ENGINE, TABLE_COLLATION FROM information_schema.tables WHERE table_schema = ? AND table_name = ? LIMIT 1`, [dbName, tableName]);
  if (!rows[0]) return { engine: null, collation: null };
  return { engine: rows[0].ENGINE || rows[0].engine || null, collation: rows[0].TABLE_COLLATION || rows[0].table_collation || null };
}

function normDefault(v) {
  if (v === null || v === undefined) return null;
  return String(v).toUpperCase().replace(/\s+/g, " ").trim();
}
function includesToken(actual, expected) {
  return String(actual || "").toLowerCase().includes(String(expected || "").toLowerCase());
}

function sanitizeDiagnosticText(value, maxLen = 500) {
  let text = String(value ?? "");
  // Redact common credential/connection-string patterns before truncation.
  text = text
    .replace(/(mysql:\/\/)([^@\s:/]+):([^@\s]+)@/gi, "$1[REDACTED]:[REDACTED]@")
    .replace(/\b(password|passwd|pwd|db_password|database_password)\s*=\s*([^\s,;]+)/gi, "$1=[REDACTED]")
    .replace(/\b(DB_PASSWORD|MYSQL_PWD)\s*[:=]\s*[^\s,;]+/g, "$1=[REDACTED]");
  // Remove control chars except tab/newline/carriage return, then normalize whitespace.
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (text.length > maxLen) return `${text.slice(0, maxLen)}...`;
  return text;
}

async function verifyTableSchema(conn, dbName, tableName, expected) {
  const issues = [];
  const exists = await tableExists(conn, dbName, tableName);
  if (!exists) return [`Missing table '${tableName}'`];
  const tableMeta = await getTableEngine(conn, dbName, tableName);
  const engine = tableMeta.engine;
  if (expected.engine && String(engine).toUpperCase() !== String(expected.engine).toUpperCase()) issues.push(`Table ${tableName} engine mismatch: expected ${expected.engine}, got ${engine}`);
  if (expected.tableCollation && String(tableMeta.collation || "").toLowerCase() !== String(expected.tableCollation).toLowerCase()) issues.push(`Table ${tableName} collation mismatch: expected ${expected.tableCollation}, got ${tableMeta.collation}`);
  const cols = await getColumns(conn, dbName, tableName);
  const colMap = new Map(cols.map((c) => [c.COLUMN_NAME, c]));
  for (const name of Object.keys(expected.columns)) {
    if (!colMap.has(name)) issues.push(`Table ${tableName} missing column '${name}'`);
  }
  for (const name of colMap.keys()) {
    if (!expected.columns[name]) issues.push(`Table ${tableName} has unexpected column '${name}'`);
  }
  for (const [name, spec] of Object.entries(expected.columns)) {
    const col = colMap.get(name);
    if (!col) continue;
    if (String(col.DATA_TYPE).toLowerCase() !== String(spec.dataType).toLowerCase()) issues.push(`Table ${tableName}.${name} type mismatch: expected ${spec.dataType}, got ${col.DATA_TYPE}`);
    if (spec.columnType && String(col.COLUMN_TYPE).toLowerCase() !== String(spec.columnType).toLowerCase()) issues.push(`Table ${tableName}.${name} column type mismatch: expected ${spec.columnType}, got ${col.COLUMN_TYPE}`);
    const nullable = String(col.IS_NULLABLE).toUpperCase() === "YES";
    if (nullable !== !!spec.nullable) issues.push(`Table ${tableName}.${name} nullability mismatch: expected ${spec.nullable ? "NULL" : "NOT NULL"}, got ${col.IS_NULLABLE}`);
    if (spec.default !== undefined) {
      const actualDef = normDefault(col.COLUMN_DEFAULT);
      const expectedDef = normDefault(spec.default);
      if (actualDef !== expectedDef) issues.push(`Table ${tableName}.${name} default mismatch: expected ${spec.default}, got ${col.COLUMN_DEFAULT}`);
    }
    if (spec.columnKey !== undefined && String(col.COLUMN_KEY || "") !== String(spec.columnKey)) issues.push(`Table ${tableName}.${name} key mismatch: expected ${spec.columnKey}, got ${col.COLUMN_KEY}`);
    if (spec.extraIncludes && !includesToken(col.EXTRA, spec.extraIncludes)) issues.push(`Table ${tableName}.${name} EXTRA mismatch: expected to include '${spec.extraIncludes}', got '${col.EXTRA}'`);
  }

  const indexes = await getIndexes(conn, dbName, tableName);
  for (const [idxName, spec] of Object.entries(expected.indexes || {})) {
    const actual = indexes.get(idxName);
    if (!actual) { issues.push(`Table ${tableName} missing index '${idxName}'`); continue; }
    if (actual.unique !== !!spec.unique) issues.push(`Table ${tableName} index ${idxName} uniqueness mismatch`);
    if (actual.columns.join(",") !== spec.columns.join(",")) issues.push(`Table ${tableName} index ${idxName} columns mismatch: expected (${spec.columns.join(",")}), got (${actual.columns.join(",")})`);
  }
  for (const idxName of indexes.keys()) {
    if (!(expected.indexes || {})[idxName]) issues.push(`Table ${tableName} has unexpected index '${idxName}'`);
  }

  const fks = await getForeignKeys(conn, dbName, tableName);
  const fkMap = new Map(fks.map((fk) => [fk.name, fk]));
  for (const spec of expected.foreignKeys || []) {
    const actual = fkMap.get(spec.name);
    if (!actual) { issues.push(`Table ${tableName} missing foreign key '${spec.name}'`); continue; }
    const expectedColumns = spec.columns || [spec.column];
    const expectedRefColumns = spec.refColumns || [spec.refColumn];
    const actualColumns = actual.columns || [actual.column];
    const actualRefColumns = actual.refColumns || [actual.refColumn];
    const expectedUpdate = spec.updateRule ? String(spec.updateRule).toUpperCase() : null;
    const updateMismatch = expectedUpdate ? actual.updateRule !== expectedUpdate : false;
    const columnsMatch = actualColumns.length === expectedColumns.length && actualColumns.every((col, i) => col === expectedColumns[i]);
    const refColumnsMatch = actualRefColumns.length === expectedRefColumns.length && actualRefColumns.every((col, i) => col === expectedRefColumns[i]);
    if (!columnsMatch || actual.refTable !== spec.refTable || !refColumnsMatch || actual.deleteRule !== String(spec.deleteRule).toUpperCase() || updateMismatch) issues.push(`Table ${tableName} foreign key ${spec.name} mismatch`);
  }
  for (const name of fkMap.keys()) {
    if (!(expected.foreignKeys || []).some((fk) => fk.name === name)) issues.push(`Table ${tableName} has unexpected foreign key '${name}'`);
  }

  const { checks, ownershipKnown } = await getChecks(conn, dbName, tableName, expected.checks || []);
  const checkMap = new Map(checks.map((c) => [c.name, c]));
  for (const spec of expected.checks || []) {
    const actual = checkMap.get(spec.name);
    if (!actual) { issues.push(`Table ${tableName} missing CHECK '${spec.name}'`); continue; }
    const clause = actual.clause.replace(/\s+/g, " ").toLowerCase();
    if (!clause.includes(String(spec.clauseContains).replace(/\s+/g, " ").toLowerCase())) issues.push(`Table ${tableName} CHECK ${spec.name} clause mismatch`);
  }
  if (ownershipKnown) {
    for (const name of checkMap.keys()) {
      if (!(expected.checks || []).some((c) => c.name === name)) issues.push(`Table ${tableName} has unexpected CHECK '${name}'`);
    }
  }
  return issues;
}

export async function verifyMigrationSchema(conn, dbName, migration) {
  const expected = EXPECTED_SCHEMA_BY_FILE[migration.filename];
  const manifestIssues = validateMigrationManifest(expected, migration.filename);
  if (manifestIssues.length > 0) throw new Error(`Schema manifest invalid for ${migration.filename}: ${manifestIssues.join("; ")}`);
  const issues = [];
  for (const [tableName, spec] of Object.entries(expected.tables)) {
    issues.push(...await verifyTableSchema(conn, dbName, tableName, spec));
  }
  if (issues.length > 0) throw new Error(`Post-migration verification failed for ${migration.filename}: ${issues.join("; ")}`);
}

async function getTrackingRows(conn) {
  const [rows] = await conn.execute(`SELECT id, filename, checksum, status, started_at, applied_at, finished_at, execution_time_ms, error_message FROM \`${MIGRATIONS_TABLE}\` ORDER BY id ASC`);
  return rows;
}

async function collectBlockingMigrationDiagnostics(conn, dbName, appliedRows) {
  const diagnostics = [];
  if (!Array.isArray(appliedRows) || appliedRows.length === 0) return diagnostics;
  const seen = new Set();
  for (const row of appliedRows) {
    const status = normalizeStatus(row.status);
    if (!["started", "failed"].includes(status)) continue;
    const filename = String(row.filename || "");
    if (!filename || seen.has(`${status}:${filename}`)) continue;
    seen.add(`${status}:${filename}`);
    const manifest = EXPECTED_SCHEMA_BY_FILE[filename];
    const manifestIssues = validateMigrationManifest(manifest, filename);
    if (manifestIssues.length > 0) {
      diagnostics.push({
        type: "schema_diagnostic_unavailable",
        filename,
        message: `Schema diagnostics unavailable for ${filename}: ${sanitizeDiagnosticText(manifestIssues.join("; "), 300)}`,
      });
      continue;
    }
    try {
      const driftMessages = [];
      let presentTableCount = 0;
      for (const [tableName, spec] of Object.entries(manifest.tables)) {
        if (await tableExists(conn, dbName, tableName)) presentTableCount += 1;
        const tableIssues = await verifyTableSchema(conn, dbName, tableName, spec);
        for (const msg of tableIssues) driftMessages.push(msg);
      }
      if (driftMessages.length === 0) {
        diagnostics.push({
          type: "failed_migration_schema_state",
          filename,
          message: `Schema diagnostic for ${filename} (${status}): expected manifest objects are present; no manifest drift detected. Manual recovery is still required because tracking status is not applied.`,
        });
      } else {
        const summary = presentTableCount === 0
          ? "no expected tables found"
          : `partial schema present (${presentTableCount}/${Object.keys(manifest.tables).length} expected table(s) found)`;
        diagnostics.push({
          type: "partial_schema_drift",
          filename,
          message: `Schema drift detected for ${filename} (${status}, ${summary}): ${sanitizeDiagnosticText(driftMessages.join("; "), 900)}. Manual recovery required; do not rerun automatically.`,
        });
      }
    } catch (err) {
      diagnostics.push({
        type: "schema_diagnostic_unavailable",
        filename,
        message: `Schema diagnostics unavailable for ${filename} (${status}): ${sanitizeDiagnosticText(err && err.message ? err.message : String(err), 300)}`,
      });
    }
  }
  return diagnostics;
}

async function validateTrackingTable(conn, dbName) {
  const issues = [];
  const exists = await tableExists(conn, dbName, MIGRATIONS_TABLE);
  if (!exists) return { exists: false, issues };
  const cols = await getColumns(conn, dbName, MIGRATIONS_TABLE);
  const colMap = new Map(cols.map((c) => [c.COLUMN_NAME, c]));
  for (const [name, spec] of Object.entries(EXPECTED_TRACKING_COLUMNS)) {
    const col = colMap.get(name);
    if (!col) { issues.push(`schema_migrations missing column '${name}'`); continue; }
    if (String(col.DATA_TYPE).toLowerCase() !== spec.dataType) issues.push(`schema_migrations.${name} type mismatch`);
    const nullable = String(col.IS_NULLABLE).toUpperCase() === "YES";
    if (nullable !== !!spec.nullable) issues.push(`schema_migrations.${name} nullability mismatch`);
    if (spec.columnKey && String(col.COLUMN_KEY || "") !== spec.columnKey) issues.push(`schema_migrations.${name} key mismatch`);
    if (spec.extraIncludes && !includesToken(col.EXTRA, spec.extraIncludes)) issues.push(`schema_migrations.${name} EXTRA mismatch`);
  }
  const indexes = await getIndexes(conn, dbName, MIGRATIONS_TABLE);
  const anyUniqueFilename = [...indexes.values()].some((idx) => idx.unique && idx.columns.join(",") === "filename");
  if (!anyUniqueFilename) issues.push("schema_migrations missing UNIQUE index on filename");
  return { exists: true, issues };
}

export async function inspectState(conn, dbName, rootDir) {
  const dir = migrationsDir(rootDir);
  const discovered = await discoverMigrationFiles(dir);
  const allTables = await getAllUserTables(conn, dbName);
  const trackingValidation = await validateTrackingTable(conn, dbName);
  const trackingExists = trackingValidation.exists;
  const trackingIssues = trackingValidation.issues.map((msg) => ({ type: "invalid_tracking_schema", filename: MIGRATIONS_TABLE, message: msg }));

  let appliedRows = [];
  if (trackingExists && trackingIssues.length === 0) {
    appliedRows = await getTrackingRows(conn);
  }

  const { plan, issues: planIssues, pending, applied, blocked } = planMigrations(discovered, appliedRows);
  const manifestIssues = collectManifestPreflightIssues(discovered);
  const diagnostics = (trackingExists && trackingIssues.length === 0)
    ? await collectBlockingMigrationDiagnostics(conn, dbName, appliedRows)
    : [];
  const issues = [...trackingIssues, ...planIssues, ...manifestIssues, ...diagnostics];

  const unexpectedTables = allTables.filter((t) => !TRACKING_TABLE_ALLOWED.has(t));
  let dbState = "unknown";
  if (allTables.length === 0) dbState = "fresh";
  else if (trackingExists && unexpectedTables.length === 0) dbState = trackingIssues.length === 0 ? "tracked-empty" : "blocked-invalid-tracking";
  else if (trackingExists) dbState = trackingIssues.length === 0 ? "tracked" : "blocked-invalid-tracking";
  else dbState = "existing-untracked";

  if (dbState === "existing-untracked") {
    issues.push({ type: "existing_untracked", filename: null, message: `Database contains user tables without migration tracking (${unexpectedTables.join(", ")}). Automatic apply is blocked.` });
  }
  if (dbState === "blocked-invalid-tracking") {
    issues.push({ type: "invalid_tracking_schema", filename: MIGRATIONS_TABLE, message: "schema_migrations exists but its structure is invalid. Manual recovery is required." });
  }
  if (trackingExists && trackingIssues.length === 0 && unexpectedTables.length > 0) {
    const expectedTables = new Set();
    for (const mig of discovered) {
      const manifest = EXPECTED_SCHEMA_BY_FILE[mig.filename];
      if (isPlainObject(manifest) && isPlainObject(manifest.tables)) Object.keys(manifest.tables).forEach((t) => expectedTables.add(t));
    }
    for (const t of unexpectedTables) {
      if (!expectedTables.has(t)) issues.push({ type: "unexpected_table", filename: null, message: `Unexpected user table '${t}' exists. Automatic apply is blocked.` });
    }
  }

  return { dir, discovered, trackingExists, trackingIssues, allTables, unexpectedTables, appliedRows, plan, issues, pending, applied, blocked, dbState };
}

function printPlan(state, modeLabel) {
  console.log(`Mode: ${modeLabel}`);
  console.log(`Migrations dir: ${state.dir}`);
  console.log(`Database state: ${state.dbState}`);
  console.log(`Discovered migrations (${state.discovered.length}):`);
  for (const m of state.discovered) console.log(`  - ${m.filename}  ${m.checksum}`);
  if (state.discovered.length === 0) console.log("  (none)");
  console.log(`Applied (${state.applied.length}):`);
  for (const m of state.applied) console.log(`  - ${m.filename}`);
  if (state.applied.length === 0) console.log("  (none)");
  console.log(`Pending (${state.pending.length}):`);
  for (const m of state.pending) console.log(`  - ${m.filename}`);
  if (state.pending.length === 0) console.log("  (none)");
  const blockingRows = Array.isArray(state.appliedRows)
    ? state.appliedRows.filter((r) => ["started", "failed"].includes(normalizeStatus(r.status)))
    : [];
  if (blockingRows.length > 0) {
    console.log("Blocking migration records (manual recovery required; no automatic rerun/reset):");
    for (const r of blockingRows) {
      const err = sanitizeDiagnosticText(r.error_message || "", 300);
      const when = r.finished_at || r.started_at || r.applied_at || null;
      console.log(`  - ${r.filename} status=${r.status}${when ? ` at=${when}` : ""}${r.execution_time_ms != null ? ` execution_time_ms=${r.execution_time_ms}` : ""}${err ? ` error=${err}` : ""}`);
    }
  }
  if (state.issues.length > 0) { console.log("Issues:"); for (const i of state.issues) console.log(`  - ${i.message}`); } else { console.log("Issues: none"); }
  if (state.allTables.length > 0) console.log(`Existing user tables: ${state.allTables.join(", ")}`);
  else console.log("Existing user tables: (none)");
}

async function createMigrationsTableFreshOnly(conn) {
  await conn.query(CANONICAL_SCHEMA_MIGRATIONS_DDL);
}

async function baselineTrackingStructureIssues(conn, dbName) {
  const issues = [];
  const exists = await tableExists(conn, dbName, MIGRATIONS_TABLE);
  if (!exists) return { exists: false, issues: [`Missing table '${MIGRATIONS_TABLE}'`] };
  const engineMeta = await getTableEngine(conn, dbName, MIGRATIONS_TABLE);
  if (String(engineMeta.engine || "").toUpperCase() !== "INNODB") issues.push(`schema_migrations engine mismatch: expected InnoDB, got ${engineMeta.engine}`);
  if (String(engineMeta.collation || "").toLowerCase() !== "utf8mb4_0900_ai_ci") issues.push(`schema_migrations collation mismatch: expected utf8mb4_0900_ai_ci, got ${engineMeta.collation}`);
  issues.push(...await verifyTableSchema(conn, dbName, MIGRATIONS_TABLE, {
    engine: "InnoDB",
    tableCollation: "utf8mb4_0900_ai_ci",
    columns: EXPECTED_TRACKING_COLUMNS,
    indexes: { PRIMARY: { unique: true, columns: ["id"] }, uniq_schema_migrations_filename: { unique: true, columns: ["filename"] } },
    foreignKeys: [],
    checks: [],
  }));
  return { exists: true, issues: [...new Set(issues)] };
}

function assertBaselineConfirmation(confirmDbName, expectedDbName) {
  const confirm = String(confirmDbName || "").trim();
  if (!confirm) throw new Error("Baseline blocked: explicit database name confirmation is required (--confirm <db_name>).");
  if (confirm !== String(expectedDbName || "")) throw new Error(`Baseline blocked: confirmation database name '${confirm}' does not match connected/configured database '${expectedDbName}'.`);
}

function assertTargetedApplyConfirmation(confirmDbName, expectedDbName) {
  const confirm = String(confirmDbName || "").trim();
  if (!confirm) throw new Error("Targeted apply blocked: explicit database name confirmation is required (--confirm <db_name>).");
  if (confirm !== String(expectedDbName || "")) throw new Error(`Targeted apply blocked: confirmation database name '${confirm}' does not match connected/configured database '${expectedDbName}'.`);
}

function assertApplyConfirmation(confirmDbName, expectedDbName) {
  const confirm = String(confirmDbName || "").trim();
  if (!confirm) throw new Error("Apply blocked: explicit database name confirmation is required (--confirm <db_name>).");
  if (confirm !== String(expectedDbName || "")) throw new Error(`Apply blocked: confirmation database name '${confirm}' does not match connected/configured database '${expectedDbName}'.`);
}

export function normalizeTargetedApplyRequest(only) {
  const values = Array.isArray(only) ? only : [only];
  if (values.length !== 1) throw new Error("Targeted apply blocked: exactly one --only <filename> is required.");
  const filename = String(values[0] || "").trim();
  if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(filename)) throw new Error(`Targeted apply blocked: invalid migration filename '${filename}'.`);
  const pinnedChecksum = TARGETED_MIGRATION_CHECKSUMS[filename];
  if (!pinnedChecksum) throw new Error(`Targeted apply blocked: '${filename}' is not in the targeted-apply allowlist.`);
  if (!EXPECTED_SCHEMA_BY_FILE[filename]) throw new Error(`Targeted apply blocked: no schema manifest defined for ${filename}.`);
  return { filename, pinnedChecksum };
}

async function collectTargetedApplyEligibility(conn, dbName, rootDir, target) {
  const state = await inspectState(conn, dbName, rootDir);
  if (state.issues.length > 0) throw new Error(`Targeted apply blocked: ${state.issues.map((i) => i.message).join(" | ")}`);
  if (!state.trackingExists) throw new Error("Targeted apply blocked: schema_migrations tracking table is missing.");
  if (state.dbState !== "tracked") throw new Error(`Targeted apply blocked: tracked database state is required, got '${state.dbState}'.`);

  const discoveredByName = new Map(state.discovered.map((m) => [m.filename, m]));
  const migration = discoveredByName.get(target.filename);
  if (!migration) throw new Error(`Targeted apply blocked: ${target.filename} is not discovered in the canonical migrations directory.`);
  if (String(migration.checksum).toLowerCase() !== target.pinnedChecksum.toLowerCase()) throw new Error(`Targeted apply blocked: checksum mismatch for ${target.filename}: pinned=${target.pinnedChecksum} actual=${migration.checksum}`);

  const appliedByName = new Map(state.appliedRows.map((r) => [r.filename, r]));
  for (const filename of BASELINE_001_003_FILENAMES) {
    const row = appliedByName.get(filename);
    if (!row) throw new Error(`Targeted apply blocked: baseline migration ${filename} is not tracked as applied.`);
    if (normalizeStatus(row.status) !== "applied") throw new Error(`Targeted apply blocked: baseline migration ${filename} is not applied.`);
    const pinned = PINNED_BASELINE_001_003_CHECKSUMS[filename];
    if (String(row.checksum).toLowerCase() !== pinned.toLowerCase()) throw new Error(`Targeted apply blocked: checksum mismatch for baseline migration ${filename}: pinned=${pinned} applied=${row.checksum}`);
    const baselineMigration = discoveredByName.get(filename);
    if (!baselineMigration) throw new Error(`Targeted apply blocked: baseline migration file ${filename} is missing from disk.`);
    await verifyMigrationSchema(conn, dbName, baselineMigration);
  }

  if (appliedByName.has(target.filename)) throw new Error(`Targeted apply blocked: ${target.filename} is already present in schema_migrations.`);
  if (!state.pending.some((p) => p.filename === target.filename)) throw new Error(`Targeted apply blocked: ${target.filename} is not pending.`);

  const expected = EXPECTED_SCHEMA_BY_FILE[target.filename];
  for (const tableName of Object.keys(expected.tables)) {
    if (await tableExists(conn, dbName, tableName)) throw new Error(`Targeted apply blocked: table '${tableName}' already exists. Manual recovery is required before retrying.`);
  }

  const fresh = await loadMigrationBytesByName(state.dir, target.filename);
  if (String(fresh.checksum).toLowerCase() !== target.pinnedChecksum.toLowerCase()) throw new Error(`Targeted apply blocked: checksum changed during preflight for ${target.filename}.`);

  return {
    state,
    full: { ...migration, pinnedChecksum: target.pinnedChecksum },
    earlierPending: state.pending.filter((p) => p.filename < target.filename).map((p) => p.filename),
  };
}

async function loadMigrationBytesByName(dir, filename) {
  const fullPath = path.join(dir, filename);
  const { promises: fsp } = await import("node:fs");
  const bytes = await fsp.readFile(fullPath);
  return { filename, fullPath, bytes, checksum: checksumBytes(bytes) };
}

async function collectBaselineEligibility(conn, dbName, rootDir, { recoverEmptyTracking = false } = {}) {
  const dir = migrationsDir(rootDir);
  const discovered = await discoverMigrationFiles(dir);
  const manifestIssues = collectManifestPreflightIssues(discovered);
  if (manifestIssues.length > 0) throw new Error(`Baseline blocked: ${manifestIssues.map((i) => i.message).join(" | ")}`);
  const discoveredByName = new Map(discovered.map((m) => [m.filename, m]));
  const missingFiles = BASELINE_001_003_FILENAMES.filter((n) => !discoveredByName.has(n));
  if (missingFiles.length > 0) throw new Error(`Baseline blocked: required baseline migration file(s) missing from disk: ${missingFiles.join(", ")}`);

  const baselineMigrations = BASELINE_001_003_FILENAMES.map((filename) => {
    const m = discoveredByName.get(filename);
    if (!isValidChecksum(m.checksum)) throw new Error(`Baseline blocked: invalid local checksum format for ${filename}`);
    const pinned = PINNED_BASELINE_001_003_CHECKSUMS[filename];
    if (String(m.checksum).toLowerCase() !== String(pinned).toLowerCase()) throw new Error(`Baseline blocked: checksum mismatch for ${filename}: pinned=${pinned} actual=${m.checksum}`);
    const expected = EXPECTED_SCHEMA_BY_FILE[filename];
    if (!expected) throw new Error(`Baseline blocked: no schema manifest defined for ${filename}`);
    return { ...m, pinnedChecksum: pinned };
  });

  const allTables = await getAllUserTables(conn, dbName);
  const trackingExists = allTables.includes(MIGRATIONS_TABLE);
  const appTables = allTables.filter((t) => t !== MIGRATIONS_TABLE).sort();
  const expectedTables = [...BASELINE_001_003_EXPECTED_TABLES];
  const missingTables = expectedTables.filter((t) => !appTables.includes(t));
  const extraTables = appTables.filter((t) => !expectedTables.includes(t));

  if (!trackingExists) {
    if (recoverEmptyTracking) throw new Error(`Baseline blocked: --recover-empty-tracking was requested but ${MIGRATIONS_TABLE} does not exist.`);
  } else {
    const structure = await baselineTrackingStructureIssues(conn, dbName);
    if (structure.issues.length > 0) throw new Error(`Baseline blocked: ${MIGRATIONS_TABLE} exists but is not canonical: ${structure.issues.join("; ")}`);
    const rows = await getTrackingRows(conn);
    if (rows.length !== 0) throw new Error(`Baseline blocked: ${MIGRATIONS_TABLE} already contains ${rows.length} row(s); duplicate/partial baseline adoption is not allowed.`);
    if (!recoverEmptyTracking) throw new Error(`Baseline blocked: ${MIGRATIONS_TABLE} already exists. Use guarded recovery only for a canonical empty tracking table after full revalidation (--recover-empty-tracking).`);
  }

  if (missingTables.length > 0 || extraTables.length > 0) {
    const parts = [];
    if (missingTables.length > 0) parts.push(`missing tables: ${missingTables.join(", ")}`);
    if (extraTables.length > 0) parts.push(`unexpected tables: ${extraTables.join(", ")}`);
    throw new Error(`Baseline blocked: existing database table set does not exactly match baseline 001-003 scope (${parts.join("; ")}).`);
  }

  for (const migration of baselineMigrations) {
    await verifyMigrationSchema(conn, dbName, migration);
  }

  for (const filename of BASELINE_001_003_FILENAMES) {
    const fresh = await loadMigrationBytesByName(dir, filename);
    const pinned = PINNED_BASELINE_001_003_CHECKSUMS[filename];
    if (fresh.checksum.toLowerCase() !== pinned.toLowerCase()) throw new Error(`Baseline blocked: checksum changed during preflight for ${filename}.`);
  }

  return { dir, discovered, baselineMigrations, allTables, appTables, trackingExists, dbState: trackingExists ? "tracked-empty-canonical" : "existing-untracked" };
}

async function markMigrationStarted(conn, filename, checksum) {
  const [result] = await conn.execute(`INSERT INTO \`${MIGRATIONS_TABLE}\` (filename, checksum, status, started_at) VALUES (?, ?, 'started', CURRENT_TIMESTAMP)`, [filename, checksum]);
  return result.insertId;
}
async function markMigrationApplied(conn, id, executionTimeMs) {
  await conn.execute(`UPDATE \`${MIGRATIONS_TABLE}\` SET status='applied', applied_at=CURRENT_TIMESTAMP, finished_at=CURRENT_TIMESTAMP, execution_time_ms=?, error_message=NULL WHERE id=?`, [executionTimeMs, id]);
}
async function markMigrationFailed(conn, id, executionTimeMs, message) {
  const safeMessage = String(message || "Unknown error").slice(0, 1000);
  await conn.execute(`UPDATE \`${MIGRATIONS_TABLE}\` SET status='failed', finished_at=CURRENT_TIMESTAMP, execution_time_ms=?, error_message=? WHERE id=?`, [executionTimeMs, safeMessage, id]);
}

function isFreshBootstrapIncompleteRecoveryState(state) {
  return state.dbState === "tracked-empty"
    && state.trackingExists === true
    && Array.isArray(state.trackingIssues) && state.trackingIssues.length === 0
    && Array.isArray(state.appliedRows) && state.appliedRows.length === 0
    && Array.isArray(state.unexpectedTables) && state.unexpectedTables.length === 0
    && Array.isArray(state.allTables) && state.allTables.length === 1 && state.allTables[0] === MIGRATIONS_TABLE
    && Array.isArray(state.issues) && state.issues.length === 0;
}

function assertSafeToApply(state) {
  if (state.issues.length > 0) throw new Error(`Migration blocked: ${state.issues.map((i) => i.message).join(" | ")}`);
  if (state.dbState === "existing-untracked") throw new Error("Migration blocked: existing untracked database detected. Baseline adoption is out of scope. No changes were made.");
  if (state.dbState === "blocked-invalid-tracking") throw new Error("Migration blocked: schema_migrations structure is invalid. Manual recovery is required.");
  if (state.pending.length === 0) return { nothingToDo: true };
  if (state.dbState === "fresh") return { nothingToDo: false, recoveryBootstrap: false };
  if (isFreshBootstrapIncompleteRecoveryState(state)) return { nothingToDo: false, recoveryBootstrap: true };
  throw new Error("Migration blocked: this stage only allows automatic apply on a genuinely fresh database (no user tables). Existing/tracked non-fresh apply is not enabled.");
}

export async function runBaseline({ rootDir, confirmDbName, recoverEmptyTracking = false, deps = {} }) {
  const {
    loadMigrationEnv: _loadMigrationEnv = loadMigrationEnv,
    createMigrationConnection: _createMigrationConnection = createMigrationConnection,
    verifyConnection: _verifyConnection = verifyConnection,
    acquireLock: _acquireLock = acquireLock,
    releaseLock: _releaseLock = releaseLock,
    migrationLockName: _migrationLockName = migrationLockName,
  } = deps;
  const config = _loadMigrationEnv();
  const conn = await _createMigrationConnection(config);
  let lockName = null;
  let lockAcquired = false;
  let originalError = null;
  let trackingTableCreatedThisRun = false;
  try {
    const info = await _verifyConnection(conn, config.database);
    assertBaselineConfirmation(confirmDbName, info.dbName);
    lockName = _migrationLockName(info.dbName);
    console.log(`Database: ${info.dbName}`);
    console.log(`MySQL version: ${info.version}`);
    console.log(`Connection: ${JSON.stringify(redactConfig(config))}`);
    console.log("Mode: baseline (records existing 001-003 as applied; no historical migration SQL is executed)");

    await _acquireLock(conn, lockName, 10);
    lockAcquired = true;
    console.log(`Acquired migration lock: ${lockName}`);

    const eligibility = await collectBaselineEligibility(conn, info.dbName, rootDir, { recoverEmptyTracking });
    console.log(`Migrations dir: ${eligibility.dir}`);
    console.log(`Baseline candidates: ${eligibility.baselineMigrations.map((m) => m.filename).join(", ")}`);
    console.log(`Existing user tables: ${eligibility.allTables.join(", ") || "(none)"}`);
    console.log(`Tracking table present: ${eligibility.trackingExists ? "yes (canonical empty; guarded recovery)" : "no"}`);

    if (!eligibility.trackingExists) {
      console.log("Creating schema_migrations tracking table (canonical structure)...");
      await createMigrationsTableFreshOnly(conn);
      trackingTableCreatedThisRun = true;
      console.log("Created schema_migrations tracking table.");
    } else {
      console.log("Guarded recovery mode: using existing canonical empty schema_migrations table (no drop/recreate).");
    }

    await conn.query("START TRANSACTION");
    try {
      const [existingRows] = await conn.execute(`SELECT filename, checksum, status FROM \`${MIGRATIONS_TABLE}\` ORDER BY id ASC`);
      if (existingRows.length !== 0) throw new Error(`Baseline blocked: ${MIGRATIONS_TABLE} is not empty before insert (found ${existingRows.length} row(s)).`);
      for (const m of eligibility.baselineMigrations) {
        const pinned = PINNED_BASELINE_001_003_CHECKSUMS[m.filename];
        if (m.checksum.toLowerCase() !== pinned.toLowerCase()) throw new Error(`Baseline blocked: runtime checksum does not match pinned constant for ${m.filename}.`);
        await conn.execute(
          `INSERT INTO \`${MIGRATIONS_TABLE}\` (filename, checksum, status, started_at, applied_at, finished_at, execution_time_ms, error_message) VALUES (?, ?, 'applied', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0, NULL)`,
          [m.filename, pinned]
        );
      }
      const [rowsAfter] = await conn.execute(`SELECT filename, checksum, status FROM \`${MIGRATIONS_TABLE}\` ORDER BY id ASC`);
      if (rowsAfter.length !== eligibility.baselineMigrations.length) throw new Error(`Baseline blocked: expected ${eligibility.baselineMigrations.length} baseline rows but found ${rowsAfter.length} after insert.`);
      for (let i = 0; i < eligibility.baselineMigrations.length; i++) {
        const expected = eligibility.baselineMigrations[i];
        const actual = rowsAfter[i];
        if (!actual || actual.filename !== expected.filename || String(actual.checksum).toLowerCase() !== expected.pinnedChecksum.toLowerCase() || String(actual.status).toLowerCase() !== "applied") {
          throw new Error(`Baseline blocked: post-insert verification inside transaction failed for ${expected.filename}.`);
        }
      }
      await conn.query("COMMIT");
    } catch (txErr) {
      try {
        await conn.query("ROLLBACK");
      } catch (rollbackErr) {
        const txMsg = txErr && txErr.message ? txErr.message : String(txErr);
        const rbMsg = rollbackErr && rollbackErr.message ? rollbackErr.message : String(rollbackErr);
        throw new Error(`Baseline failed and rollback also failed: ${txMsg}; rollback error: ${rbMsg}`);
      }
      throw txErr;
    }

    const finalRows = await getTrackingRows(conn);
    const finalByName = new Map(finalRows.map((r) => [r.filename, r]));
    for (const m of eligibility.baselineMigrations) {
      const row = finalByName.get(m.filename);
      if (!row) throw new Error(`Baseline post-verification failed: missing row for ${m.filename}.`);
      if (String(row.status).toLowerCase() !== "applied") throw new Error(`Baseline post-verification failed: ${m.filename} is not applied.`);
      if (String(row.checksum).toLowerCase() !== m.pinnedChecksum.toLowerCase()) throw new Error(`Baseline post-verification failed: checksum mismatch for ${m.filename}.`);
    }
    console.log(`Baseline adoption recorded successfully for ${eligibility.baselineMigrations.length} migration(s). No historical migration SQL was executed.`);
    return { ok: true, baselined: eligibility.baselineMigrations.map((m) => ({ filename: m.filename, checksum: m.pinnedChecksum })), trackingTableCreatedThisRun, info };
  } catch (err) {
    originalError = err;
    throw err;
  } finally {
    let cleanupError = null;
    if (lockAcquired && lockName) {
      try {
        await _releaseLock(conn, lockName);
        console.log(`Released migration lock: ${lockName}`);
      } catch (releaseErr) {
        cleanupError = releaseErr;
        console.error(`Warning: failed to release migration lock ${lockName}: ${releaseErr && releaseErr.message ? releaseErr.message : String(releaseErr)}`);
      }
    }
    try {
      await conn.end();
    } catch (endErr) {
      if (!cleanupError) cleanupError = endErr;
      console.error(`Warning: failed to close migration DB connection: ${endErr && endErr.message ? endErr.message : String(endErr)}`);
    }
    if (!originalError && cleanupError) throw cleanupError;
  }
}

export async function runStatus({ rootDir, deps = {} }) {
  const {
    loadMigrationEnv: _loadMigrationEnv = loadMigrationEnv,
    createMigrationConnection: _createMigrationConnection = createMigrationConnection,
    verifyConnection: _verifyConnection = verifyConnection,
  } = deps;
  const config = _loadMigrationEnv();
  const conn = await _createMigrationConnection(config);
  let originalError = null;
  try {
    const info = await _verifyConnection(conn, config.database);
    console.log(`Database: ${info.dbName}`);
    console.log(`MySQL version: ${info.version}`);
    console.log(`Connection: ${JSON.stringify(redactConfig(config))}`);
    const state = await inspectState(conn, info.dbName, rootDir);
    printPlan(state, "status (read-only)");
    if (state.issues.length > 0) console.log("Status: BLOCKED (issues detected).");
    else if (state.pending.length > 0) console.log("Status: pending migrations can be reviewed; apply is only safe on a genuinely fresh database in this stage.");
    else console.log("Status: up to date.");
    console.log("No SQL was executed. No schema_migrations table was created or modified.");
    return { ok: state.issues.length === 0, state, info };
  } catch (err) {
    originalError = err;
    throw err;
  } finally {
    try {
      await conn.end();
    } catch (endErr) {
      console.error(`Warning: failed to close migration DB connection: ${endErr && endErr.message ? endErr.message : String(endErr)}`);
      if (!originalError) throw endErr;
    }
  }
}

export async function runDryRun({ rootDir, deps = {} }) {
  const {
    loadMigrationEnv: _loadMigrationEnv = loadMigrationEnv,
    createMigrationConnection: _createMigrationConnection = createMigrationConnection,
    verifyConnection: _verifyConnection = verifyConnection,
  } = deps;
  const config = _loadMigrationEnv();
  const conn = await _createMigrationConnection(config);
  let originalError = null;
  try {
    const info = await _verifyConnection(conn, config.database);
    console.log(`Database: ${info.dbName}`);
    console.log(`MySQL version: ${info.version}`);
    console.log(`Connection: ${JSON.stringify(redactConfig(config))}`);
    const state = await inspectState(conn, info.dbName, rootDir);
    printPlan(state, "dry-run (read-only)");
    let blockedReason = null;
    if (state.issues.length > 0) blockedReason = "issues detected";
    else if (state.dbState !== "fresh" && state.pending.length > 0) blockedReason = "automatic apply is only allowed on a genuinely fresh database in this stage";
    if (blockedReason) {
      console.log(`Dry-run result: BLOCKED - ${blockedReason}.`);
      console.log("No SQL was executed. No schema_migrations table was created or modified.");
      return { ok: false, blockedReason, state, info };
    }
    if (state.pending.length === 0) {
      console.log("Dry-run result: nothing to apply.");
      console.log("No SQL was executed. No schema_migrations table was created or modified.");
      return { ok: true, state, info };
    }
    console.log("Dry-run execution plan (NOT executed):");
    for (const m of state.discovered) {
      if (state.applied.some((a) => a.filename === m.filename)) {
        console.log(`  SKIP ${m.filename} (already applied)`);
      } else {
        const statements = loadMigrationStatements(m);
        console.log(`  APPLY ${m.filename} (${statements.length} statement(s), checksum ${m.checksum})`);
        for (let i = 0; i < statements.length; i++) {
          const preview = statements[i].replace(/\s+/g, " ").slice(0, 120);
          console.log(`    ${i + 1}. ${preview}${statements[i].length > 120 ? "..." : ""}`);
        }
      }
    }
    console.log("No SQL was executed. No schema_migrations table was created or modified.");
    return { ok: true, state, info };
  } catch (err) {
    originalError = err;
    throw err;
  } finally {
    try {
      await conn.end();
    } catch (endErr) {
      console.error(`Warning: failed to close migration DB connection: ${endErr && endErr.message ? endErr.message : String(endErr)}`);
      if (!originalError) throw endErr;
    }
  }
}

export async function runApply({ rootDir, confirmDbName, deps = {} }) {
  const {
    loadMigrationEnv: _loadMigrationEnv = loadMigrationEnv,
    createMigrationConnection: _createMigrationConnection = createMigrationConnection,
    verifyConnection: _verifyConnection = verifyConnection,
    acquireLock: _acquireLock = acquireLock,
    releaseLock: _releaseLock = releaseLock,
    migrationLockName: _migrationLockName = migrationLockName,
  } = deps;
  const config = _loadMigrationEnv();
  const conn = await _createMigrationConnection(config);
  let lockName = null;
  let lockAcquired = false;
  let originalError = null;
  try {
    const info = await _verifyConnection(conn, config.database);
    assertApplyConfirmation(confirmDbName, info.dbName);
    lockName = _migrationLockName(info.dbName);
    console.log(`Database: ${info.dbName}`);
    console.log(`MySQL version: ${info.version}`);
    console.log(`Connection: ${JSON.stringify(redactConfig(config))}`);

    await _acquireLock(conn, lockName, 10);
    lockAcquired = true;
    console.log(`Acquired migration lock: ${lockName}`);

    const state = await inspectState(conn, info.dbName, rootDir);
    printPlan(state, "apply");
    const safety = assertSafeToApply(state);
    if (safety.nothingToDo) {
      console.log("No pending migrations. Nothing to apply.");
      return { ok: true, applied: [], state, info };
    }

    if (safety.recoveryBootstrap) {
      console.log("Fresh bootstrap recovery confirmed (canonical empty schema_migrations only; no app tables/rows). Continuing without recreating tracking table...");
    } else {
      console.log("Fresh database confirmed (no user tables). Creating schema_migrations tracking table...");
      await createMigrationsTableFreshOnly(conn);
      console.log("Created schema_migrations with status tracking (started/applied/failed).");
    }

    const applied = [];
    for (const migration of state.pending) {
      const full = state.discovered.find((m) => m.filename === migration.filename);
      const fresh = await loadMigrationBytesByName(state.dir, migration.filename);
      if (String(fresh.checksum).toLowerCase() !== String(full.checksum).toLowerCase()) {
        throw new Error(`Migration blocked: checksum changed before apply for ${migration.filename}: discovered=${full.checksum} current=${fresh.checksum}. No SQL was executed and no tracking row was written for this migration.`);
      }
      const statements = loadMigrationStatements(fresh);
      console.log(`Recording ${migration.filename} as started...`);
      const trackingId = await markMigrationStarted(conn, full.filename, fresh.checksum);
      const start = nowMs();
      try {
        console.log(`Applying ${migration.filename} (${statements.length} statement(s))...`);
        let phase = "sql_execution";
        try {
          for (let i = 0; i < statements.length; i++) {
            const preview = statements[i].replace(/\s+/g, " ").slice(0, 120);
            console.log(`  executing statement ${i + 1}/${statements.length}: ${preview}${statements[i].length > 120 ? "..." : ""}`);
            await conn.query(statements[i]);
          }
          phase = "schema_verification";
          await verifyMigrationSchema(conn, info.dbName, full);
        } catch (innerErr) {
          innerErr.stage = phase;
          throw innerErr;
        }
        const elapsed = Math.max(0, nowMs() - start);
        await markMigrationApplied(conn, trackingId, elapsed);
        console.log(`Applied ${migration.filename} (${elapsed} ms) and recorded as applied.`);
        applied.push({ filename: full.filename, checksum: fresh.checksum, executionTimeMs: elapsed });
      } catch (err) {
        const elapsed = Math.max(0, nowMs() - start);
        const stage = err && err.stage ? err.stage : "migration";
        const message = sanitizeDiagnosticText(err && err.message ? err.message : String(err), 800);
        const stageLabel = stage === "schema_verification" ? "during post-migration schema verification" : (stage === "sql_execution" ? "during SQL execution" : "during migration");
        try {
          await markMigrationFailed(conn, trackingId, elapsed, `[${stage}] ${message}`);
        } catch (markErr) {
          const markMsg = sanitizeDiagnosticText(markErr && markErr.message ? markErr.message : String(markErr), 300);
          throw new Error(`Migration failed in ${full.filename} ${stageLabel}: ${message}. Additionally failed to record failed status: ${markMsg}. Manual recovery is required. Migration was NOT marked as applied.`);
        }
        throw new Error(`Migration failed in ${full.filename} ${stageLabel}: ${message}. The migration was recorded as failed (not applied). DDL may be partially applied and cannot be rolled back automatically. Manual recovery is required before retrying; automatic rerun is blocked.`);
      }
    }

    console.log(`Migration complete. Applied ${applied.length} migration(s).`);
    return { ok: true, applied, state, info };
  } catch (err) {
    originalError = err;
    throw err;
  } finally {
    let cleanupError = null;
    if (lockAcquired && lockName) {
      try {
        await _releaseLock(conn, lockName);
        console.log(`Released migration lock: ${lockName}`);
      } catch (releaseErr) {
        cleanupError = releaseErr;
        console.error(`Warning: failed to release migration lock ${lockName}: ${releaseErr && releaseErr.message ? releaseErr.message : String(releaseErr)}`);
      }
    }
    try {
      await conn.end();
    } catch (endErr) {
      if (!cleanupError) cleanupError = endErr;
      console.error(`Warning: failed to close migration DB connection: ${endErr && endErr.message ? endErr.message : String(endErr)}`);
    }
    if (!originalError && cleanupError) {
      throw cleanupError;
    }
  }
}

export async function runApplyTargeted({ rootDir, only, confirmDbName, deps = {} }) {
  const {
    loadMigrationEnv: _loadMigrationEnv = loadMigrationEnv,
    createMigrationConnection: _createMigrationConnection = createMigrationConnection,
    verifyConnection: _verifyConnection = verifyConnection,
    acquireLock: _acquireLock = acquireLock,
    releaseLock: _releaseLock = releaseLock,
    migrationLockName: _migrationLockName = migrationLockName,
  } = deps;
  const target = normalizeTargetedApplyRequest(only);
  const config = _loadMigrationEnv();
  const conn = await _createMigrationConnection(config);
  let lockName = null;
  let lockAcquired = false;
  let originalError = null;
  try {
    const info = await _verifyConnection(conn, config.database);
    assertTargetedApplyConfirmation(confirmDbName, info.dbName);
    lockName = _migrationLockName(info.dbName);
    console.log(`Database: ${info.dbName}`);
    console.log(`MySQL version: ${info.version}`);
    console.log(`Connection: ${JSON.stringify(redactConfig(config))}`);
    console.log(`Mode: targeted apply (only ${target.filename}); no other pending migration will be executed`);

    await _acquireLock(conn, lockName, 10);
    lockAcquired = true;
    console.log(`Acquired migration lock: ${lockName}`);

    const eligibility = await collectTargetedApplyEligibility(conn, info.dbName, rootDir, target);
    printPlan(eligibility.state, "apply-targeted");
    console.log(`Target confirmed: ${target.filename} (pinned checksum ${target.pinnedChecksum}).`);
    if (eligibility.earlierPending.length > 0) {
      console.log(`Earlier pending migrations intentionally not executed: ${eligibility.earlierPending.join(", ")}`);
    }

    const full = eligibility.full;
    const statements = loadMigrationStatements(full);
    console.log(`Recording ${full.filename} as started...`);
    const trackingId = await markMigrationStarted(conn, full.filename, full.pinnedChecksum);
    const start = nowMs();
    try {
      console.log(`Applying ${full.filename} (${statements.length} statement(s))...`);
      let phase = "sql_execution";
      try {
        for (let i = 0; i < statements.length; i++) {
          const preview = statements[i].replace(/\s+/g, " ").slice(0, 120);
          console.log(`  executing statement ${i + 1}/${statements.length}: ${preview}${statements[i].length > 120 ? "..." : ""}`);
          await conn.query(statements[i]);
        }
        phase = "schema_verification";
        await verifyMigrationSchema(conn, info.dbName, full);
      } catch (innerErr) {
        innerErr.stage = phase;
        throw innerErr;
      }
      const elapsed = Math.max(0, nowMs() - start);
      await markMigrationApplied(conn, trackingId, elapsed);
      console.log(`Applied ${full.filename} (${elapsed} ms) and recorded as applied.`);
    } catch (err) {
      const elapsed = Math.max(0, nowMs() - start);
      const stage = err && err.stage ? err.stage : "migration";
      const message = sanitizeDiagnosticText(err && err.message ? err.message : String(err), 800);
      const stageLabel = stage === "schema_verification" ? "during post-migration schema verification" : (stage === "sql_execution" ? "during SQL execution" : "during migration");
      try {
        await markMigrationFailed(conn, trackingId, elapsed, `[${stage}] ${message}`);
      } catch (markErr) {
        const markMsg = sanitizeDiagnosticText(markErr && markErr.message ? markErr.message : String(markErr), 300);
        throw new Error(`Targeted migration failed in ${full.filename} ${stageLabel}: ${message}. Additionally failed to record failed status: ${markMsg}. Manual recovery is required. Migration was NOT marked as applied.`);
      }
      throw new Error(`Targeted migration failed in ${full.filename} ${stageLabel}: ${message}. The migration was recorded as failed (not applied). DDL may be partially applied and cannot be rolled back automatically. Manual recovery is required before retrying; automatic rerun is blocked.`);
    }

    const finalRows = await getTrackingRows(conn);
    const finalRow = finalRows.find((r) => r.filename === full.filename);
    if (!finalRow) throw new Error(`Targeted apply post-verification failed: missing row for ${full.filename}.`);
    if (normalizeStatus(finalRow.status) !== "applied") throw new Error(`Targeted apply post-verification failed: ${full.filename} is not applied.`);
    if (String(finalRow.checksum).toLowerCase() !== full.pinnedChecksum.toLowerCase()) throw new Error(`Targeted apply post-verification failed: checksum mismatch for ${full.filename}.`);

    console.log(`Targeted apply complete. Applied ${full.filename} only. Other pending migrations remain unchanged.`);
    return { ok: true, applied: [{ filename: full.filename, checksum: full.pinnedChecksum }], state: eligibility.state, info };
  } catch (err) {
    originalError = err;
    throw err;
  } finally {
    let cleanupError = null;
    if (lockAcquired && lockName) {
      try {
        await _releaseLock(conn, lockName);
        console.log(`Released migration lock: ${lockName}`);
      } catch (releaseErr) {
        cleanupError = releaseErr;
        console.error(`Warning: failed to release migration lock ${lockName}: ${releaseErr && releaseErr.message ? releaseErr.message : String(releaseErr)}`);
      }
    }
    try {
      await conn.end();
    } catch (endErr) {
      if (!cleanupError) cleanupError = endErr;
      console.error(`Warning: failed to close migration DB connection: ${endErr && endErr.message ? endErr.message : String(endErr)}`);
    }
    if (!originalError && cleanupError) {
      throw cleanupError;
    }
  }
}
