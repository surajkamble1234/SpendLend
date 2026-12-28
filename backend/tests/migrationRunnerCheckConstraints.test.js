import test from "node:test";
import assert from "node:assert/strict";
import { verifyMigrationSchema } from "../scripts/lib/migrationRunner.js";

const MIGRATION = { filename: "003_create_expense_tables.sql" };
const DB = "spendlend";

function makeConn({ joinRows = [], tableConstraintRows = [], checkConstraintRows = [], checkConstraintThrows = null, checkConstraintThrowsOnTableName = false, joinRowsByTable = null }) {
  const calls = [];
  const lower = (s) => String(s).toLowerCase();
  const hasSchemaTableFilter = (sql) => {
    const s = lower(sql);
    return s.includes("table_schema = ?") && s.includes("table_name = ?");
  };
  const conn = {
    calls,
    async execute(sql, params = []) {
      calls.push({ sql, params });
      const s = lower(sql);
      // table existence / engine / collation
      if (s.includes("from information_schema.tables") && hasSchemaTableFilter(sql) && s.includes("limit 1")) {
        const table = params[1];
        if (table === "expenses" || table === "expense_splits") {
          return [[{ ENGINE: "InnoDB", TABLE_COLLATION: "utf8mb4_0900_ai_ci" }], []];
        }
        return [[], []];
      }
      // columns
      if (s.includes("from information_schema.columns") && hasSchemaTableFilter(sql)) {
        const table = params[1];
        const cols = table === "expenses" ? [
          { COLUMN_NAME: "id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "PRI", EXTRA: "auto_increment" },
          { COLUMN_NAME: "group_id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "MUL", EXTRA: "" },
          { COLUMN_NAME: "paid_by_user_id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "MUL", EXTRA: "" },
          { COLUMN_NAME: "created_by_user_id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "MUL", EXTRA: "" },
          { COLUMN_NAME: "title", DATA_TYPE: "varchar", COLUMN_TYPE: "varchar(150)", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "description", DATA_TYPE: "varchar", COLUMN_TYPE: "varchar(255)", IS_NULLABLE: "YES", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "amount", DATA_TYPE: "decimal", COLUMN_TYPE: "decimal(10,2)", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "category", DATA_TYPE: "varchar", COLUMN_TYPE: "varchar(50)", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "expense_date", DATA_TYPE: "date", COLUMN_TYPE: "date", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "split_method", DATA_TYPE: "enum", COLUMN_TYPE: "enum('equal','custom')", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "created_at", DATA_TYPE: "timestamp", COLUMN_TYPE: "timestamp", IS_NULLABLE: "YES", COLUMN_DEFAULT: "CURRENT_TIMESTAMP", COLUMN_KEY: "", EXTRA: "DEFAULT_GENERATED" },
          { COLUMN_NAME: "updated_at", DATA_TYPE: "timestamp", COLUMN_TYPE: "timestamp", IS_NULLABLE: "YES", COLUMN_DEFAULT: "CURRENT_TIMESTAMP", COLUMN_KEY: "", EXTRA: "DEFAULT_GENERATED on update CURRENT_TIMESTAMP" },
        ] : [
          { COLUMN_NAME: "id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "PRI", EXTRA: "auto_increment" },
          { COLUMN_NAME: "expense_id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "MUL", EXTRA: "" },
          { COLUMN_NAME: "user_id", DATA_TYPE: "int", COLUMN_TYPE: "int", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "MUL", EXTRA: "" },
          { COLUMN_NAME: "share_amount", DATA_TYPE: "decimal", COLUMN_TYPE: "decimal(10,2)", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "", EXTRA: "" },
          { COLUMN_NAME: "created_at", DATA_TYPE: "timestamp", COLUMN_TYPE: "timestamp", IS_NULLABLE: "YES", COLUMN_DEFAULT: "CURRENT_TIMESTAMP", COLUMN_KEY: "", EXTRA: "DEFAULT_GENERATED" },
        ];
        return [cols, []];
      }
      // indexes
      if (s.includes("from information_schema.statistics")) {
        const table = params[1];
        const rows = table === "expenses" ? [
          { INDEX_NAME: "PRIMARY", NON_UNIQUE: 0, SEQ_IN_INDEX: 1, COLUMN_NAME: "id" },
          { INDEX_NAME: "idx_expenses_group_date", NON_UNIQUE: 1, SEQ_IN_INDEX: 1, COLUMN_NAME: "group_id" },
          { INDEX_NAME: "idx_expenses_group_date", NON_UNIQUE: 1, SEQ_IN_INDEX: 2, COLUMN_NAME: "expense_date" },
          { INDEX_NAME: "idx_expenses_group_created", NON_UNIQUE: 1, SEQ_IN_INDEX: 1, COLUMN_NAME: "group_id" },
          { INDEX_NAME: "idx_expenses_group_created", NON_UNIQUE: 1, SEQ_IN_INDEX: 2, COLUMN_NAME: "created_at" },
          { INDEX_NAME: "idx_expenses_paid_by", NON_UNIQUE: 1, SEQ_IN_INDEX: 1, COLUMN_NAME: "paid_by_user_id" },
          { INDEX_NAME: "idx_expenses_created_by", NON_UNIQUE: 1, SEQ_IN_INDEX: 1, COLUMN_NAME: "created_by_user_id" },
        ] : [
          { INDEX_NAME: "PRIMARY", NON_UNIQUE: 0, SEQ_IN_INDEX: 1, COLUMN_NAME: "id" },
          { INDEX_NAME: "uniq_expense_split_user", NON_UNIQUE: 0, SEQ_IN_INDEX: 1, COLUMN_NAME: "expense_id" },
          { INDEX_NAME: "uniq_expense_split_user", NON_UNIQUE: 0, SEQ_IN_INDEX: 2, COLUMN_NAME: "user_id" },
          { INDEX_NAME: "idx_expense_splits_user", NON_UNIQUE: 1, SEQ_IN_INDEX: 1, COLUMN_NAME: "user_id" },
        ];
        return [rows, []];
      }
      // foreign keys
      if (s.includes("from information_schema.key_column_usage")) {
        const table = params[1];
        const rows = table === "expenses" ? [
          { CONSTRAINT_NAME: "fk_expenses_created_by", COLUMN_NAME: "created_by_user_id", REFERENCED_TABLE_NAME: "users", REFERENCED_COLUMN_NAME: "id", DELETE_RULE: "RESTRICT", UPDATE_RULE: "NO ACTION", ORDINAL_POSITION: 1 },
          { CONSTRAINT_NAME: "fk_expenses_group", COLUMN_NAME: "group_id", REFERENCED_TABLE_NAME: "spend_groups", REFERENCED_COLUMN_NAME: "id", DELETE_RULE: "CASCADE", UPDATE_RULE: "NO ACTION", ORDINAL_POSITION: 1 },
          { CONSTRAINT_NAME: "fk_expenses_paid_by", COLUMN_NAME: "paid_by_user_id", REFERENCED_TABLE_NAME: "users", REFERENCED_COLUMN_NAME: "id", DELETE_RULE: "RESTRICT", UPDATE_RULE: "NO ACTION", ORDINAL_POSITION: 1 },
        ] : [
          { CONSTRAINT_NAME: "fk_expense_splits_expense", COLUMN_NAME: "expense_id", REFERENCED_TABLE_NAME: "expenses", REFERENCED_COLUMN_NAME: "id", DELETE_RULE: "CASCADE", UPDATE_RULE: "NO ACTION", ORDINAL_POSITION: 1 },
          { CONSTRAINT_NAME: "fk_expense_splits_user", COLUMN_NAME: "user_id", REFERENCED_TABLE_NAME: "users", REFERENCED_COLUMN_NAME: "id", DELETE_RULE: "RESTRICT", UPDATE_RULE: "NO ACTION", ORDINAL_POSITION: 1 },
        ];
        return [rows, []];
      }
      // CHECKs: join query (contains both table_constraints and check_constraints)
      if (s.includes("from information_schema.table_constraints") && s.includes("join information_schema.check_constraints")) {
        const table = params[1];
        if (joinRowsByTable && table in joinRowsByTable) return [joinRowsByTable[table], []];
        return [joinRows, []];
      }
      // CHECKs: table_constraints only
      if (s.includes("from information_schema.table_constraints")) {
        return [tableConstraintRows, []];
      }
      // CHECKs: check_constraints only
      if (s.includes("from information_schema.check_constraints")) {
        if (checkConstraintThrows) throw checkConstraintThrows;
        // Best-effort TABLE_NAME-filtered fallback; not available on MySQL 8.0 / some TiDB metadata views.
        if (s.includes("table_name = ?")) {
          if (checkConstraintThrowsOnTableName) throw new Error("Unknown column 'TABLE_NAME' in 'where clause'");
          const table = params[1];
          return [checkConstraintRows.filter((r) => (r.TABLE_NAME ?? r.table_name) === table), []];
        }
        // Schema-wide clause lookup (safe columns only)
        return [checkConstraintRows, []];
      }
      return [[], []];
    },
  };
  return conn;
}

test("verifyMigrationSchema detects CHECKs via TiDB metadata shape (TABLE_CONSTRAINTS missing CHECK rows; CHECK_CONSTRAINTS has names/clauses, no TABLE_NAME)", async () => {
  const conn = makeConn({
    joinRows: [],              // inner join returns empty (observed on TiDB)
    tableConstraintRows: [],   // TABLE_CONSTRAINTS does not return CHECK constraints (observed)
    checkConstraintRows: [     // CHECK_CONSTRAINTS returns names+clauses (TABLE_NAME unavailable in MySQL/TiDB-safe lookup)
      { CONSTRAINT_NAME: "chk_expenses_amount_positive", CHECK_CLAUSE: "(`amount` > 0)" },
      { CONSTRAINT_NAME: "chk_expense_splits_share_positive", CHECK_CLAUSE: "(`share_amount` > 0)" },
    ],
    checkConstraintThrowsOnTableName: true, // TABLE_NAME-filtered fallback is not supported
  });

  await assert.doesNotReject(() => verifyMigrationSchema(conn, DB, MIGRATION));
  const sawTableNameFallback = conn.calls.some((c) => String(c.sql).toLowerCase().includes("from information_schema.check_constraints") && String(c.sql).toLowerCase().includes("table_name = ?"));
  const sawSchemaWideLookup = conn.calls.some((c) => {
    const s = String(c.sql).toLowerCase();
    return s.includes("from information_schema.check_constraints") && s.includes("constraint_schema = ?") && !s.includes("table_name = ?");
  });
  assert.ok(sawTableNameFallback);
  assert.ok(sawSchemaWideLookup);
});

test("verifyMigrationSchema still passes MySQL-style metadata (join returns CHECK rows)", async () => {
  const conn = makeConn({
    joinRowsByTable: {
      expenses: [{ CONSTRAINT_NAME: "chk_expenses_amount_positive", CHECK_CLAUSE: "(`amount` > 0)" }],
      expense_splits: [{ CONSTRAINT_NAME: "chk_expense_splits_share_positive", CHECK_CLAUSE: "(`share_amount` > 0)" }],
    },
    tableConstraintRows: [],
    checkConstraintRows: [],
  });

  await assert.doesNotReject(() => verifyMigrationSchema(conn, DB, MIGRATION));
  // join path used; TiDB fallback not needed
  assert.ok(conn.calls.some((c) => String(c.sql).toLowerCase().includes("join information_schema.check_constraints")));
  assert.ok(!conn.calls.some((c) => String(c.sql).toLowerCase().includes("from information_schema.check_constraints where constraint_schema = ? and table_name = ?")));
});

test("verifyMigrationSchema fails when CHECK clause mismatches (name exists)", async () => {
  const conn = makeConn({
    joinRows: [],
    tableConstraintRows: [],
    checkConstraintRows: [
      { CONSTRAINT_NAME: "chk_expenses_amount_positive", CHECK_CLAUSE: "(`amount` > 10)" },
      { CONSTRAINT_NAME: "chk_expense_splits_share_positive", CHECK_CLAUSE: "(`share_amount` > 0)" },
    ],
    checkConstraintThrowsOnTableName: true,
  });

  await assert.rejects(() => verifyMigrationSchema(conn, DB, MIGRATION), /clause mismatch/);
});

test("verifyMigrationSchema fails when an expected CHECK is missing (TiDB metadata shape, ownership unknown)", async () => {
  const conn = makeConn({
    joinRows: [],
    tableConstraintRows: [],
    checkConstraintRows: [
      { CONSTRAINT_NAME: "chk_expenses_amount_positive", CHECK_CLAUSE: "(`amount` > 0)" },
      // chk_expense_splits_share_positive missing
    ],
    checkConstraintThrowsOnTableName: true,
  });

  await assert.rejects(() => verifyMigrationSchema(conn, DB, MIGRATION), /missing CHECK 'chk_expense_splits_share_positive'/);
});

test("verifyMigrationSchema ignores unrelated schema CHECK constraints when table ownership is unknown", async () => {
  const conn = makeConn({
    joinRows: [],
    tableConstraintRows: [],
    checkConstraintRows: [
      { CONSTRAINT_NAME: "chk_expenses_amount_positive", CHECK_CLAUSE: "(`amount` > 0)" },
      { CONSTRAINT_NAME: "chk_expense_splits_share_positive", CHECK_CLAUSE: "(`share_amount` > 0)" },
      { CONSTRAINT_NAME: "chk_other_table_unrelated", CHECK_CLAUSE: "(`x` > 0)" },
    ],
    checkConstraintThrowsOnTableName: true,
  });

  await assert.doesNotReject(() => verifyMigrationSchema(conn, DB, MIGRATION));
});

test("verifyMigrationSchema reports unexpected CHECK when table-scoped ownership is known (MySQL join path)", async () => {
  const conn = makeConn({
    joinRowsByTable: {
      expenses: [
        { CONSTRAINT_NAME: "chk_expenses_amount_positive", CHECK_CLAUSE: "(`amount` > 0)" },
        { CONSTRAINT_NAME: "chk_expenses_extra", CHECK_CLAUSE: "(`amount` < 999999)" },
      ],
      expense_splits: [{ CONSTRAINT_NAME: "chk_expense_splits_share_positive", CHECK_CLAUSE: "(`share_amount` > 0)" }],
    },
    tableConstraintRows: [],
    checkConstraintRows: [],
  });

  await assert.rejects(() => verifyMigrationSchema(conn, DB, MIGRATION), /unexpected CHECK 'chk_expenses_extra'/);
});