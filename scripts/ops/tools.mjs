import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
export const root = fileURLToPath(new URL("../../", import.meta.url));
export const wrangler = join(root, "apps/api/node_modules/.bin/wrangler");
export const migrations = join(root, "packages/database/migrations");
export const files = readdirSync(migrations)
  .filter((f) => f.endsWith(".sql"))
  .sort();
export const sha = (value) => createHash("sha256").update(value).digest("hex");
export const checksum = (file) => sha(readFileSync(file));
export function requireSafe(ok, code) {
  if (!ok) throw Error(code);
}
export async function temporary(fn) {
  process.umask(0o077);
  const dir = mkdtempSync(join(tmpdir(), "msf-"));
  const cleanup = () => rmSync(dir, { force: true, recursive: true });
  const stop = () => {
    cleanup();
    process.exit(1);
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    return await fn(dir);
  } finally {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
    cleanup();
  }
}
// Never inherit arbitrary credentials or forward command output to runner logs.
export function quiet(command, args, dir, extra = {}, input) {
  const result = spawnSync(command, args, {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      CI: "true",
      LANG: "en_US.UTF-8",
      WRANGLER_LOG_PATH: join(dir, "wrangler.log"),
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_HIDE_BANNER: "true",
      ...extra,
    },
    input,
    encoding: "utf8",
    timeout: 600000,
    maxBuffer: 4 * 1024 * 1024,
  });
  requireSafe(
    result.status === 0,
    command === wrangler ? "WRANGLER_FAILED" : "TOOL_FAILED",
  );
  return result.stdout;
}
