import { randomBytes, createHash } from "node:crypto";
import { development, withDatabase } from "./ops/local.mjs";
if (!process.stdout.isTTY || process.env.CI)
  throw Error("Use an interactive local terminal");
process.umask(0o077);
const code = randomBytes(32).toString("hex");
const hash = createHash("sha256").update(code).digest("hex");
const workspace = "00000000-0000-4000-8000-000000000002";
try {
  await withDatabase(development, (db) =>
    db.batch([
      db
        .prepare(
          "INSERT OR IGNORE INTO workspaces(id,name) VALUES(?,'Keluarga Saya')",
        )
        .bind(workspace),
      db
        .prepare(
          "DELETE FROM invitations WHERE workspace=? AND role='owner' AND claimed IS NULL",
        )
        .bind(workspace),
      db
        .prepare(
          "INSERT INTO invitations(digest,workspace,name,role,expires) VALUES(?,(SELECT id FROM workspaces WHERE id=? AND NOT EXISTS(SELECT 1 FROM members)),'Pemilik','owner',unixepoch()+900)",
        )
        .bind(hash, workspace),
    ]),
  );
  console.log(
    "Local invitation, expires in 15 minutes. Keep private.\n" + code,
  );
} catch {
  console.error(
    "Provisioning refused. Check migrations and whether an owner already exists.",
  );
  process.exitCode = 1;
}
