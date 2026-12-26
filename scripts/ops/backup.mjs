import { DatabaseSync, constants as sql } from "node:sqlite";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  copyFileSync,
  constants,
} from "node:fs";
import { join } from "node:path";
import {
  files,
  requireSafe,
  quiet,
  checksum,
  temporary,
  wrangler,
} from "./tools.mjs";

export const tables = [
  "workspaces",
  "members",
  "wallets",
  "categories",
  "transactions",
  "financial_periods",
  "audit",
  "import_batches",
  "import_rows",
  "budget_months",
  "budget_items",
  "savings_goals",
  "goal_entries",
  "reconciliations",
  "review_notes",
  "close_snapshots",
  "agent_keys",
  "agent_requests",
  "agent_drafts",
];
export const ephemeral = [
  "sessions",
  "challenges",
  "passkeys",
  "invitations",
  "limits",
];
export function inspect(file) {
  requireSafe(
    statSync(file).size > 0 && statSync(file).size <= 128 * 1024 * 1024,
    "EXPORT_SIZE",
  );
  const db = new DatabaseSync(":memory:", {
    enableForeignKeyConstraints: false,
    allowExtension: false,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    db.setAuthorizer((action, name) =>
      [
        sql.SQLITE_ATTACH,
        sql.SQLITE_DETACH,
        sql.SQLITE_CREATE_TRIGGER,
        sql.SQLITE_CREATE_VTABLE,
        sql.SQLITE_ALTER_TABLE,
      ].includes(action) ||
      (action === sql.SQLITE_PRAGMA && name !== "defer_foreign_keys")
        ? sql.SQLITE_DENY
        : sql.SQLITE_OK,
    );
    db.exec(readFileSync(file, "utf8"));
    db.setAuthorizer(null);
    const names = db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map((r) => r.name)
      .sort();
    requireSafe(
      JSON.stringify(names) ===
        JSON.stringify([...tables, ...ephemeral, "d1_migrations"].sort()),
      "EXPORT_TABLES",
    );
    const applied = db
      .prepare("SELECT name FROM d1_migrations ORDER BY id")
      .all()
      .map((r) => r.name);
    requireSafe(
      applied.length > 0 &&
        applied.length <= files.length &&
        applied.every((f, i) => f === files[i]),
      "EXPORT_HISTORY",
    );
    requireSafe(
      db.prepare("PRAGMA quick_check").get().quick_check === "ok" &&
        !db.prepare("PRAGMA foreign_key_check").get(),
      "EXPORT_INTEGRITY",
    );
    db.prepare("SELECT workspace,wallet,delta FROM movements LIMIT 0").all();
    return db;
  } catch {
    db.close();
    throw Error("EXPORT_INVALID");
  }
}
export function seal(dir, file, publicKey, fingerprint) {
  requireSafe(
    /^[0-9A-F]{40}$/.test(fingerprint) &&
      publicKey.startsWith("-----BEGIN PGP PUBLIC KEY BLOCK-----") &&
      !publicKey.includes("PRIVATE KEY"),
    "RECIPIENT_REQUIRED",
  );
  inspect(file).close();
  const home = join(dir, "recipient");
  mkdirSync(home, { mode: 0o700 });
  const pgp = (args, input) =>
    quiet(
      "gpg",
      [
        "--no-options",
        "--homedir",
        home,
        "--batch",
        "--no-auto-key-retrieve",
        "--no-autostart",
        ...args,
      ],
      dir,
      {},
      input,
    );
  const info = pgp(["--with-colons", "--show-keys"], publicKey);
  requireSafe(
    info.split("\n").filter((l) => l.startsWith("pub:")).length === 1 &&
      info
        .split("\n")
        .find((l) => l.startsWith("fpr:"))
        ?.split(":")[9] === fingerprint,
    "RECIPIENT_MISMATCH",
  );
  pgp(["--import"], publicKey);
  const output = join(dir, "backup.sql.gpg");
  pgp([
    "--trust-model",
    "always",
    "--encrypt",
    "--recipient",
    fingerprint,
    "--output",
    output,
    file,
  ]);
  requireSafe(
    statSync(output).size > 64 && statSync(output).size <= 64 * 1024 * 1024,
    "CIPHERTEXT_SIZE",
  );
  return { output, hash: checksum(output) };
}
export function decrypt(dir, encrypted, expected, home) {
  requireSafe(
    statSync(encrypted).size <= 64 * 1024 * 1024 &&
      /^[a-f0-9]{64}$/.test(expected) &&
      checksum(encrypted) === expected,
    "DIGEST_MISMATCH",
  );
  const file = join(dir, "restored.sql");
  quiet(
    "gpg",
    [
      "--no-options",
      "--homedir",
      home,
      "--batch",
      "--no-auto-key-retrieve",
      "--max-output",
      "134217728",
      "--output",
      file,
      "--decrypt",
      encrypted,
    ],
    dir,
  );
  return inspect(file);
}
export async function backup(
  config,
  remote,
  publicKey,
  fingerprint,
  destination,
) {
  return temporary(async (dir) => {
    const file = join(dir, "export.sql");
    const options = remote
      ? ["--remote", "--config", config]
      : ["--local", "--config", config];
    quiet(
      wrangler,
      ["d1", "export", "DB", ...options, "--output", file],
      dir,
      remote || {},
    );
    const { output, hash } = seal(dir, file, publicKey, fingerprint);
    mkdirSync(destination, { mode: 0o700 });
    copyFileSync(
      output,
      join(destination, "backup.sql.gpg"),
      constants.COPYFILE_EXCL,
    );
    writeFileSync(
      join(destination, "backup.sha256"),
      hash + "  backup.sql.gpg\n",
      { flag: "wx" },
    );
    return hash;
  });
}
