import { appendFileSync, readFileSync } from "node:fs";
import { cloudflare } from "./cloudflare.mjs";
import { createHistory, historySQL, migrationBatch } from "./schema.mjs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { root, quiet, requireSafe } from "./tools.mjs";
import { requireActions } from "./build-origin.mjs";
import { backup } from "./backup.mjs";
import {
  authorize,
  plan,
  allowMigration,
  config,
  smoke,
  pack,
  inspectBundle,
} from "./policy.mjs";

const e = process.env,
  task = process.argv[2],
  sha = e.GITHUB_SHA;
const summary = (text) => appendFileSync(e.GITHUB_STEP_SUMMARY, text + "\n\n");
const folder = join(root, "release-out");
const checked = (demo) => inspectBundle(folder, demo ? "demo" : sha, e.API);
async function guard() {
  authorize(e, sha, quiet("git", ["rev-parse", "HEAD"], root).trim());
  requireSafe(
    e.GH_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(e.GITHUB_REPOSITORY),
    "GITHUB_REQUIRED",
  );
  const head = await globalThis.fetch(
    "https://api.github.com/repos/" +
      e.GITHUB_REPOSITORY +
      "/git/ref/heads/main",
    {
      redirect: "error",
      headers: { authorization: "Bearer " + e.GH_TOKEN },
      signal: globalThis.AbortSignal.timeout(12000),
    },
  );
  requireSafe(
    head.ok && (await head.json()).object.sha === sha,
    "STALE_RELEASE",
  );
}
async function publish(branch) {
  const url = await cloudflare(e).pages(folder, branch);
  summary("Pages " + branch + " · " + sha + " · " + url);
}
function preview() {
  const event = JSON.parse(readFileSync(e.GITHUB_EVENT_PATH, "utf8")),
    pr = event.pull_request;
  requireSafe(
    e.GITHUB_EVENT_NAME === "pull_request" &&
      e.ENABLED === "true" &&
      e.RUNNER_DEBUG !== "1" &&
      pr.base.ref === "main" &&
      pr.head.repo.full_name === e.GITHUB_REPOSITORY &&
      ["OWNER", "MEMBER", "COLLABORATOR"].includes(pr.author_association) &&
      pr.user.type === "User" &&
      Number.isSafeInteger(pr.number) &&
      pr.number > 0 &&
      /^[0-9a-f]{40}$/.test(sha) &&
      pr.base.sha === quiet("git", ["rev-parse", "HEAD"], root).trim() &&
      e.TESTED_SHA === sha &&
      checked(true) === e.DIGEST,
    "PREVIEW_DENIED",
  );
  return publish("pr-" + pr.number);
}
async function run() {
  requireActions(e);
  requireSafe(/^[a-f0-9]{40}$/.test(sha), "INVALID_SHA");
  if (task === "pack") {
    const demo = e.GITHUB_EVENT_NAME === "pull_request";
    pack(folder, demo);
    appendFileSync(e.GITHUB_OUTPUT, "digest=" + checked(demo) + "\n");
    return;
  }
  if (task === "preview") return preview();
  const cfg = config(e);
  const release = ["schema", "worker", "health", "pages", "smoke"].includes(
    task,
  );
  requireSafe(e.TASK === (release ? "release" : task), "TASK_SCOPE");
  if (release) requireSafe(checked(false) === e.DIGEST, "ARTIFACT_MISMATCH");
  if (task === "health" || task === "smoke") {
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        await smoke(e, task === "smoke");
        summary(task + " passed · " + sha + " · run " + e.GITHUB_RUN_ID);
        return;
      } catch (error) {
        if (attempt === 4) throw error;
        await pause(3000);
      }
    }
  }
  await guard();
  if (task === "pages") return publish("main");
  const client = cloudflare(e);
  if (task === "worker") {
    const version = await client.worker(cfg, folder);
    summary("Worker " + version + " · " + sha);
    return;
  }
  requireSafe(["backup", "migration", "schema"].includes(task), "TASK_SCOPE");
  await client.verifyDatabase();
  if (task === "backup") {
    requireSafe(
      e.CONFIRM === "BACKUP" && e.GITHUB_EVENT_NAME === "workflow_dispatch",
      "BACKUP_APPROVAL",
    );
    const digest = await backup(
      client.exportData,
      e.BACKUP_PUBLIC_KEY,
      e.BACKUP_FINGERPRINT,
      join(e.RUNNER_TEMP, "sealed"),
    );
    summary("Encrypted backup SHA-256 " + digest + " · " + sha);
    return;
  }
  const { query } = client;
  const tables = (
    await query(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' LIMIT 100",
    )
  ).map((row) => row.name);
  const history = async () => (await query(historySQL)).map((row) => row.name);
  const applied = tables.includes("d1_migrations") ? await history() : [];
  const empty = tables.every((t) => t === "d1_migrations") && !applied.length;
  requireSafe(empty || applied.length > 0, "UNMANAGED_SCHEMA");
  const { digest, pending } = plan(e, applied);
  summary(
    "Schema · " +
      sha +
      " · applied " +
      (applied.join(", ") || "none") +
      " · pending " +
      (pending.join(", ") || "none") +
      " · review digest " +
      digest,
  );
  if (task === "schema") {
    requireSafe(!pending.length, "MIGRATION_REQUIRED");
    return;
  }
  requireSafe(
    task === "migration" && e.GITHUB_EVENT_NAME === "workflow_dispatch",
    "MIGRATION_SCOPE",
  );
  if (e.MODE === "inspect") return;
  requireSafe(e.MODE === "apply", "UNKNOWN_MODE");
  allowMigration(e, applied, empty);
  await guard();
  if (!tables.includes("d1_migrations")) await query(createHistory);
  for (const file of pending) {
    const now = await history();
    requireSafe(plan(e, now).pending[0] === file, "SCHEMA_CHANGED");
    await query(migrationBatch(file));
  }
  requireSafe(
    !plan(e, await history()).pending.length &&
      !(await query("PRAGMA foreign_key_check")).length &&
      (await query("PRAGMA quick_check"))[0]?.quick_check === "ok",
    "SCHEMA_VERIFY",
  );
  summary("Verified migration " + digest + " · backup reference " + e.BACKUP);
}
try {
  await run();
} catch (error) {
  console.error(
    "Operation stopped",
    /^[A-Z_]+$/.test(error.message) ? error.message : "CHECK_FAILED",
  );
  process.exitCode = 1;
}
