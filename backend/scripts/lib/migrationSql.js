import path from "node:path";
import crypto from "node:crypto";
import { promises as fs } from "node:fs";

const MIGRATION_NAME_RE = /^\d{3}_[a-z0-9_]+\.sql$/;

export function migrationsDir(rootDir) {
  return path.join(rootDir, "sql", "migrations");
}

export async function discoverMigrationFiles(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") {
      throw new Error(`Migrations directory not found: ${dir}`);
    }
    throw error;
  }

  const files = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".sql"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const seen = new Set();
  for (const name of files) {
    if (!MIGRATION_NAME_RE.test(name)) {
      throw new Error(`Invalid migration filename: ${name}`);
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`Duplicate migration filename: ${name}`);
    }
    seen.add(key);
  }

  const migrations = [];
  for (const filename of files) {
    const fullPath = path.join(dir, filename);
    const bytes = await fs.readFile(fullPath);
    if (bytes.length === 0) {
      throw new Error(`Migration file is empty: ${filename}`);
    }
    const checksum = crypto.createHash("sha256").update(bytes).digest("hex");
    migrations.push({ filename, fullPath, bytes, checksum });
  }
  return migrations;
}

export function sha256Hex(bytesOrBuffer) {
  return crypto.createHash("sha256").update(bytesOrBuffer).digest("hex");
}

function isMySqlDashComment(sql, i) {
  const ch = sql[i];
  const next = sql[i + 1];
  const third = sql[i + 2];
  return ch === "-" && next === "-" && (third === " " || third === "\t" || third === "\r" || third === "\n" || third === undefined);
}

function stripCommentsAndWhitespace(sql) {
  // Remove comments for emptiness check only.
  let out = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inLineComment) { if (ch === "\n") inLineComment = false; i += 1; continue; }
    if (inBlockComment) { if (ch === "*" && next === "/") { i += 2; inBlockComment = false; } else { i += 1; } continue; }
    if (inSingle) { out += ch; if (ch === "\\") { if (next !== undefined) { out += next; i += 2; continue; } } if (ch === "'" && next === "'") { out += next; i += 2; continue; } if (ch === "'") inSingle = false; i += 1; continue; }
    if (inDouble) { out += ch; if (ch === "\\") { if (next !== undefined) { out += next; i += 2; continue; } } if (ch === '"' && next === '"') { out += next; i += 2; continue; } if (ch === '"') inDouble = false; i += 1; continue; }
    if (inBacktick) { out += ch; if (ch === "`" && next === "`") { out += next; i += 2; continue; } if (ch === "`") inBacktick = false; i += 1; continue; }
    if (isMySqlDashComment(sql, i)) { inLineComment = true; i += 1; continue; }
    if (ch === "#") { inLineComment = true; i += 1; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i += 2; continue; }
    if (ch === "'") { inSingle = true; out += ch; i += 1; continue; }
    if (ch === '"') { inDouble = true; out += ch; i += 1; continue; }
    if (ch === "`") { inBacktick = true; out += ch; i += 1; continue; }
    out += ch;
    i += 1;
  }
  return out.trim();
}

export function parseSqlStatements(sql, filename = "migration.sql") {
  const statements = [];
  let current = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === "\n") inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      current += ch;
      if (ch === "*" && next === "/") {
        current += next;
        i += 2;
        inBlockComment = false;
      } else {
        i += 1;
      }
      continue;
    }
    if (inSingle) {
      current += ch;
      if (ch === "\\") {
        if (next !== undefined) { current += next; i += 2; continue; }
      }
      if (ch === "'" && next === "'") { current += next; i += 2; continue; }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === "\\") {
        if (next !== undefined) { current += next; i += 2; continue; }
      }
      if (ch === '"' && next === '"') { current += next; i += 2; continue; }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (inBacktick) {
      current += ch;
      if (ch === "`" && next === "`") { current += next; i += 2; continue; }
      if (ch === "`") inBacktick = false;
      i += 1;
      continue;
    }

    // Not in string/comment
    if (isMySqlDashComment(sql, i)) {
      inLineComment = true;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === "#") {
      inLineComment = true;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      if (sql[i + 2] === "!") {
        throw new Error(`Unsupported MySQL executable comment in ${filename}`);
      }
      inBlockComment = true;
      current += ch + next;
      i += 2;
      continue;
    }
    if (ch === "'") { inSingle = true; current += ch; i += 1; continue; }
    if (ch === '"') { inDouble = true; current += ch; i += 1; continue; }
    if (ch === "`") { inBacktick = true; current += ch; i += 1; continue; }
    if (ch === ";") {
      const stmt = current.trim();
      if (stmt) statements.push(stmt);
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }

  if (inSingle || inDouble || inBacktick || inBlockComment) {
    throw new Error(`Unterminated string or comment in ${filename}`);
  }
  const tail = current.trim();
  if (tail && stripCommentsAndWhitespace(tail)) statements.push(tail);

  for (const stmt of statements) {
    if (/^\s*delimiter\s+/im.test(stmt)) {
      throw new Error(`Unsupported DELIMITER directive in ${filename}`);
    }
  }
  const meaningful = statements.filter((s) => stripCommentsAndWhitespace(s));
  if (meaningful.length === 0) {
    throw new Error(`No SQL statements found in ${filename}`);
  }
  return meaningful;
}

export function loadMigrationStatements(migration) {
  const sql = migration.bytes.toString("utf8");
  return parseSqlStatements(sql, migration.filename);
}
