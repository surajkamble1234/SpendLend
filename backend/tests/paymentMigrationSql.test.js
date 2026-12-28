import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverMigrationFiles, loadMigrationStatements, migrationsDir, sha256Hex } from "../scripts/lib/migrationSql.js";

const MIGRATION_NAME = "004_create_payment_tables.sql";
const EXPECTED_CHECKSUM = "eed09f4d28832d5d6f0a09f2b3f93967c4f5831382be83667730e3b7e8f9c062";

const backendRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadPaymentMigration() {
  const found = await discoverMigrationFiles(migrationsDir(backendRootDir));
  const migration = found.find((m) => m.filename === MIGRATION_NAME);
  assert.ok(migration, `${MIGRATION_NAME} was not discovered`);
  return migration;
}

test("004 payment migration is discovered in order with expected checksum", async () => {
  const found = await discoverMigrationFiles(migrationsDir(backendRootDir));
  assert.deepEqual(found.map((m) => m.filename), [
    "001_create_users_table.sql",
    "002_create_group_tables.sql",
    "003_create_expense_tables.sql",
    MIGRATION_NAME,
    "005_create_personal_finance_tables.sql",
  ]);
  const migration = found.find((m) => m.filename === MIGRATION_NAME);
  assert.equal(migration.checksum, EXPECTED_CHECKSUM);
  assert.equal(migration.checksum, sha256Hex(migration.bytes));
});

test("004 payment migration parses to one additive CREATE TABLE statement", async () => {
  const migration = await loadPaymentMigration();
  const statements = loadMigrationStatements(migration);
  assert.equal(statements.length, 1);
  assert.match(statements[0], /^CREATE TABLE `payments`/);
  assert.doesNotMatch(statements[0], /^\s*(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|RENAME)\b/i);
});

test("004 payment migration uses paise integer storage and append-only fields", async () => {
  const migration = await loadPaymentMigration();
  const sql = migration.bytes.toString("utf8");
  assert.match(sql, /`amount_paise` bigint unsigned NOT NULL/);
  assert.doesNotMatch(sql, /`amount`/);
  assert.doesNotMatch(sql, /decimal\s*\(/i);
  assert.doesNotMatch(sql, /\b(float|double|real)\b/i);
  assert.match(sql, /`payment_method` enum\('cash','upi','bank_transfer','card','other'\) NOT NULL/);
  assert.match(sql, /`note` varchar\(255\) DEFAULT NULL/);
  assert.match(sql, /`client_reference` varchar\(100\) DEFAULT NULL/);
  assert.match(sql, /`created_by_user_id` int NOT NULL/);
  assert.match(sql, /`created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP/);
  assert.doesNotMatch(sql, /`updated_at`/);
});

test("004 payment migration uses RESTRICT and does not depend on group_members", async () => {
  const migration = await loadPaymentMigration();
  const sql = migration.bytes.toString("utf8");
  assert.equal((sql.match(/ON DELETE RESTRICT/g) || []).length, 4);
  assert.doesNotMatch(sql, /ON DELETE CASCADE/);
  assert.doesNotMatch(sql, /group_members/);
  assert.match(sql, /REFERENCES `spend_groups` \(`id`\)/);
  assert.equal((sql.match(/REFERENCES `users` \(`id`\)/g) || []).length, 3);
});

test("004 payment migration documents global client_reference idempotency scope", async () => {
  const migration = await loadPaymentMigration();
  const sql = migration.bytes.toString("utf8");
  assert.match(sql, /-- Global idempotency token: the same client_reference must never be reused for another payment\./);
  assert.match(sql, /UNIQUE KEY `uniq_payments_client_reference` \(`client_reference`\)/);
});

test("004 payment migration has history, payer, receiver, and validation constraints (TiDB-safe)", async () => {
  const migration = await loadPaymentMigration();
  const sql = migration.bytes.toString("utf8");
  assert.match(sql, /KEY `idx_payments_group_date` \(`group_id`,`payment_date`\)/);
  assert.match(sql, /KEY `idx_payments_group_payer` \(`group_id`,`payer_user_id`\)/);
  assert.match(sql, /KEY `idx_payments_group_receiver` \(`group_id`,`receiver_user_id`\)/);
  assert.match(sql, /KEY `idx_payments_payer` \(`payer_user_id`\)/);
  assert.match(sql, /KEY `idx_payments_receiver` \(`receiver_user_id`\)/);
  assert.match(sql, /CONSTRAINT `fk_payments_payer`[\s\S]*?FOREIGN KEY \(`payer_user_id`\) REFERENCES `users` \(`id`\) ON DELETE RESTRICT/);
  assert.match(sql, /CONSTRAINT `fk_payments_receiver`[\s\S]*?FOREIGN KEY \(`receiver_user_id`\) REFERENCES `users` \(`id`\) ON DELETE RESTRICT/);
  assert.match(sql, /CONSTRAINT `chk_payments_amount_positive`/);
  assert.match(sql, /CONSTRAINT `chk_payments_amount_safe`/);
  assert.doesNotMatch(sql, /CONSTRAINT `chk_payments_distinct_parties`/);
  assert.doesNotMatch(sql, /payer_user_id` <> `receiver_user_id/);
});
