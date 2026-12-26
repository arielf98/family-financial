import { readFileSync } from "node:fs";
import { join } from "node:path";
import { files, migrations, requireSafe } from "./tools.mjs";

export const createHistory =
  "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)";
export const historySQL =
  "SELECT name FROM d1_migrations ORDER BY id LIMIT " + (files.length + 1);
export function migrationBatch(file) {
  requireSafe(
    files.includes(file) && /^\d{4}_[a-z0-9_]+\.sql$/.test(file),
    "INVALID_MIGRATION",
  );
  const sql = readFileSync(join(migrations, file), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  requireSafe(
    sql.length > 0 &&
      sql.length < 50 &&
      sql.every((statement) => Buffer.byteLength(statement) < 100000),
    "MIGRATION_LIMIT",
  );
  return [
    ...sql.map((sql) => ({ sql })),
    { sql: "INSERT INTO d1_migrations(name) VALUES(?)", params: [file] },
  ];
}
