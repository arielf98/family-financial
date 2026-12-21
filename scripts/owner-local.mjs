import { randomBytes, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.stdout.isTTY || process.env.CI)
  throw Error("Use an interactive local terminal");
const code = randomBytes(32).toString("hex");
const hash = createHash("sha256").update(code).digest("hex");
const directory = mkdtempSync(join(tmpdir(), "msf-"));
const file = join(directory, "provision.sql");
try {
  writeFileSync(
    file,
    `INSERT OR IGNORE INTO workspaces(id,name) VALUES('00000000-0000-4000-8000-000000000002','Keluarga Saya');
DELETE FROM invitations WHERE role='owner' AND claimed IS NULL;
INSERT INTO invitations(digest,workspace,name,role,expires)
VALUES('${hash}',(SELECT id FROM workspaces WHERE id='00000000-0000-4000-8000-000000000002' AND NOT EXISTS(SELECT 1 FROM members)),'Pemilik','owner',unixepoch()+900);`,
    { mode: 0o600 },
  );
  const result = spawnSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", "--local", "--file", file],
    {
      cwd: fileURLToPath(new URL("../apps/api/", import.meta.url)),
      stdio: "ignore",
    },
  );
  if (result.status !== 0)
    throw Error(
      "Provisioning refused. Check migrations and whether an owner already exists.",
    );
  console.log(
    "Local invitation, expires in 15 minutes. Keep private.\n" + code,
  );
} finally {
  unlinkSync(file);
  rmdirSync(directory);
}
