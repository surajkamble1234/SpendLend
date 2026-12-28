#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runApply, runApplyTargeted, runBaseline, runDryRun, runStatus } from "./lib/migrationRunner.js";

// CLI exit codes:
//   0 = command completed successfully / no blocking issues
//   1 = usage, invalid command, or runtime error (including blocked/failed apply)
//   2 = status/dry-run completed read-only checks but detected blocking issues

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

function usage() {
  console.log("Usage: node scripts/migrate.js <status|dry-run>");
  console.log("Usage: node scripts/migrate.js apply --confirm <db_name>");
  console.log("Usage: node scripts/migrate.js apply --only <migration.sql> --confirm <db_name>");
  console.log("Usage: node scripts/migrate.js baseline --confirm <db_name> [--recover-empty-tracking]");
  console.log("Exit codes: 0=ok, 1=usage/runtime error, 2=status/dry-run blocked by issues");
  console.log("baseline: records existing 001-003 as applied without executing migration SQL; requires --confirm <db_name>");
  console.log("baseline --recover-empty-tracking: guarded recovery only for a canonical empty schema_migrations table after full revalidation");
  console.log("apply: normal apply requires --confirm <db_name> and is only safe on a genuinely fresh database");
  console.log("apply --only: targeted apply on a tracked database; never executes any other pending migration");
}

function parseBaselineOptions(argv) {
  let confirmDbName = null;
  let recoverEmptyTracking = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--confirm") {
      confirmDbName = argv[i + 1];
      i += 1;
      continue;
    }
    if (argv[i] === "--recover-empty-tracking") {
      recoverEmptyTracking = true;
      continue;
    }
    throw new Error(`Unknown baseline option: ${argv[i]}`);
  }
  if (!confirmDbName) throw new Error("baseline requires --confirm <db_name>");
  return { confirmDbName, recoverEmptyTracking };
}

export function parseApplyOptions(argv) {
  let only = null;
  let confirmDbName = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--only") {
      only = argv[i + 1];
      i += 1;
      continue;
    }
    if (argv[i] === "--confirm") {
      confirmDbName = argv[i + 1];
      i += 1;
      continue;
    }
    throw new Error(`Unknown apply option: ${argv[i]}`);
  }
  if (!confirmDbName) {
    throw new Error(only ? "targeted apply requires --confirm <db_name>" : "apply requires --confirm <db_name>");
  }
  if (!only) return { targeted: false, confirmDbName };
  return { targeted: true, only, confirmDbName };
}

async function main() {
  const command = (process.argv[2] || "").trim().toLowerCase();
  if (!command || command === "--help" || command === "-h") {
    usage();
    process.exit(command ? 0 : 1);
  }

  try {
    if (command === "status") {
      const result = await runStatus({ rootDir });
      process.exit(result.ok ? 0 : 2);
    }
    if (command === "dry-run") {
      const result = await runDryRun({ rootDir });
      process.exit(result.ok ? 0 : 2);
    }
    if (command === "apply") {
      const options = parseApplyOptions(process.argv.slice(3));
      const result = options.targeted
        ? await runApplyTargeted({ rootDir, only: options.only, confirmDbName: options.confirmDbName })
        : await runApply({ rootDir, confirmDbName: options.confirmDbName });
      process.exit(result.ok ? 0 : 1);
    }
    if (command === "baseline") {
      const options = parseBaselineOptions(process.argv.slice(3));
      const result = await runBaseline({ rootDir, ...options });
      process.exit(result.ok ? 0 : 1);
    }
    console.error(`Unknown command: ${command}`);
    usage();
    process.exit(1);
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    console.error(`Migration error: ${message}`);
    process.exit(1);
  }
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main();
}
