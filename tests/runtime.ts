import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes, createHash, randomUUID } from "node:crypto";
export const origin = "http://localhost:5173";
export const secret = () => randomBytes(32).toString("hex");
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function runtime(
  port?: number,
  beforeLedger?: (
    db: Awaited<ReturnType<Miniflare["getD1Database"]>>,
  ) => Promise<void>,
) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      port,
      cf: false,
      modules: true,
      scriptPath: "apps/api/dist/index.js",
      compatibilityDate: "2026-12-16",
      d1Databases: ["DB"],
      bindings: { APP_ORIGIN: origin, VERSION: "local" },
      host: "127.0.0.1",
    }),
  );
  const db = await mf.getD1Database("DB");
  const directory = "packages/database/migrations";
  for (const file of readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (file.startsWith("0001_")) await beforeLedger?.(db);
    const statements = readFileSync(directory + "/" + file, "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    await db.batch(statements.map((s) => db.prepare(s)));
  }
  const workspace = randomUUID();
  const code = secret();
  await db.batch([
    db
      .prepare("INSERT INTO workspaces(id,name) VALUES (?, 'Keluarga Nusa')")
      .bind(workspace),
    db
      .prepare(
        "INSERT INTO invitations(digest,workspace,name,role,expires) VALUES(?,?,'Anisa','owner',unixepoch()+900)",
      )
      .bind(hash(code), workspace),
  ]);
  return { mf, db, workspace, code };
}
