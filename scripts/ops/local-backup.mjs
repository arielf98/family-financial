import { readFileSync, realpathSync } from "node:fs";
import { development, withDatabase, exportLocal } from "./local.mjs";
import { dirname, isAbsolute } from "node:path";
import { backup } from "./backup.mjs";
import { root, requireSafe } from "./tools.mjs";
const { BACKUP_PUBLIC_KEY_FILE, BACKUP_FINGERPRINT, BACKUP_DIR } = process.env;
try {
  requireSafe(
    isAbsolute(BACKUP_DIR) &&
      !(realpathSync(dirname(BACKUP_DIR)) + "/").startsWith(root),
    "EXTERNAL_PATH_REQUIRED",
  );
  const digest = await backup(
    (file) => withDatabase(development, (db) => exportLocal(db, file)),
    readFileSync(BACKUP_PUBLIC_KEY_FILE, "utf8"),
    BACKUP_FINGERPRINT,
    BACKUP_DIR,
  );
  console.log("Encrypted backup SHA-256", digest);
} catch {
  console.error(
    "Local backup failed. Check destination, GPG recipient and database migrations.",
  );
  process.exitCode = 1;
}
