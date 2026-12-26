import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { root, files, requireSafe } from "./tools.mjs";
import { createHistory, historySQL, migrationBatch } from "./schema.mjs";

const legacy = join(root, "apps/api/.wrangler/state/v3");
export const development = existsSync(join(legacy, "d1"))
  ? legacy
  : join(root, "apps/api/.msf-local");
export const compatibilityDate = "2026-12-16";
export const localOptions = (dir, server = false) =>
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: server ? 8787 : 0,
    modules: true,
    cf: false,
    logRequests: false,
    ...(server
      ? { scriptPath: join(root, "apps/api/dist/index.js"), modulesRoot: root }
      : { script: "export default {}" }),
    compatibilityDate,
    resourcePersistencePath: dir,
    d1Databases: { DB: "00000000-0000-4000-8000-000000000001" },
    bindings: {
      VERSION: "local",
      APP_ORIGIN: "http://localhost:5173",
      API_ORIGIN: "http://127.0.0.1:8787",
    },
  });
export async function withDatabase(dir, fn) {
  const mf = new Miniflare(localOptions(dir));
  try {
    return await fn(await mf.getD1Database("DB"));
  } finally {
    await mf.dispose();
  }
}
export async function migrate(db) {
  const tables = (
    await db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' LIMIT 100",
      )
      .all()
  ).results;
  if (!tables.length) await db.prepare(createHistory).run();
  requireSafe(
    !tables.length || tables.some((row) => row.name === "d1_migrations"),
    "UNKNOWN_LOCAL_SCHEMA",
  );
  const applied = (await db.prepare(historySQL).all()).results;
  requireSafe(
    applied.every((row, i) => row.name === files[i]),
    "UNKNOWN_LOCAL_HISTORY",
  );
  for (const file of files.slice(applied.length)) {
    await db.batch(
      migrationBatch(file).map(({ sql, params }) =>
        params ? db.prepare(sql).bind(...params) : db.prepare(sql),
      ),
    );
  }
  requireSafe(
    (await db.prepare(historySQL).all()).results.length === files.length &&
      !(await db.prepare("PRAGMA foreign_key_check").first()) &&
      (await db.prepare("PRAGMA quick_check").first("quick_check")) === "ok",
    "LOCAL_SCHEMA_VERIFY",
  );
  return files.length - applied.length;
}
export async function exportLocal(db, path) {
  // The local D1 export pragma is specific to the pinned Miniflare package.
  const [statements] = await db
    .prepare("PRAGMA miniflare_d1_export(?,?,?);")
    .bind(0, 0)
    .raw();
  requireSafe(
    Array.isArray(statements) && statements.length > 0,
    "LOCAL_EXPORT",
  );
  writeFileSync(path, statements.join("\n"), { mode: 0o600, flag: "wx" });
}
