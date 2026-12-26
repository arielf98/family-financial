import {
  appendFileSync,
  writeFileSync,
  copyFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  root,
  files,
  temporary,
  quiet,
  wrangler,
  requireSafe,
  migrations,
} from "./tools.mjs";
import { requireActions } from "./build-origin.mjs";
import { backup } from "./backup.mjs";
import {
  authorize,
  plan,
  allowMigration,
  config,
  validName,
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
const credentials = () => {
  requireSafe(
    /^[0-9a-f]{32}$/.test(e.CLOUDFLARE_ACCOUNT_ID) &&
      e.CLOUDFLARE_API_TOKEN?.length >= 20,
    "CREDENTIAL_REQUIRED",
  );
  return {
    CLOUDFLARE_ACCOUNT_ID: e.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN: e.CLOUDFLARE_API_TOKEN,
  };
};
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
function publish(dir, branch) {
  requireSafe(validName(e.PAGES), "PAGES_NAME");
  const log = quiet(
    wrangler,
    [
      "pages",
      "deploy",
      join(folder, "web"),
      "--project-name",
      e.PAGES,
      "--branch",
      branch,
      "--commit-hash",
      sha,
      "--commit-message",
      "Verified build " + sha,
    ],
    dir,
    credentials(),
  );
  const url = log
    .match(/https:\/\/[a-z0-9]+\.[a-z0-9-]+\.pages\.dev\b/g)
    ?.find((url) => url.endsWith("." + e.PAGES + ".pages.dev"));
  requireSafe(url, "PAGES_RESULT");
  summary("Pages " + branch + " · " + sha + " · " + url);
}
function preview(dir) {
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
  publish(dir, "pr-" + pr.number);
}
async function run(dir) {
  requireActions(e);
  requireSafe(/^[a-f0-9]{40}$/.test(sha), "INVALID_SHA");
  if (task === "pack") {
    const demo = e.GITHUB_EVENT_NAME === "pull_request";
    pack(folder, demo);
    appendFileSync(e.GITHUB_OUTPUT, "digest=" + checked(demo) + "\n");
    return;
  }
  if (task === "preview") return preview(dir);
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
  if (task === "pages") return publish(dir, "main");
  const path = join(dir, "wrangler.json");
  writeFileSync(path, JSON.stringify(cfg));
  if (task === "backup") {
    requireSafe(
      e.CONFIRM === "BACKUP" && e.GITHUB_EVENT_NAME === "workflow_dispatch",
      "BACKUP_APPROVAL",
    );
    const digest = await backup(
      path,
      credentials(),
      e.BACKUP_PUBLIC_KEY,
      e.BACKUP_FINGERPRINT,
      join(e.RUNNER_TEMP, "sealed"),
    );
    summary("Encrypted backup SHA-256 " + digest + " · " + sha);
    return;
  }
  const cmd = (args) =>
    quiet(wrangler, [...args, "--config", path], dir, credentials());
  if (task === "worker") {
    copyFileSync(join(folder, "index.js"), join(dir, "index.js"));
    const log = cmd(["deploy", "--no-bundle"]);
    const version = log.match(/Version ID:\s*([a-f0-9-]{36})/i)?.[1];
    requireSafe(version, "WORKER_RESULT");
    summary("Worker version " + version + " · " + sha);
    return;
  }
  const query = (sql) => {
    const response = JSON.parse(
      cmd(["d1", "execute", "DB", "--remote", "--json", "--command", sql]),
    );
    requireSafe(
      response.length === 1 &&
        response[0].success === true &&
        Array.isArray(response[0].results),
      "D1_RESPONSE",
    );
    return response[0].results;
  };
  const tables = query(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' LIMIT 100",
  ).map((row) => row.name);
  const history = () =>
    query(
      "SELECT name FROM d1_migrations ORDER BY id LIMIT " + (files.length + 1),
    ).map((row) => row.name);
  const applied = tables.includes("d1_migrations") ? history() : [];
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
  const pathToSQL = join(dir, "migrations");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(pathToSQL);
  for (const f of files) copyFileSync(join(migrations, f), join(pathToSQL, f));
  await guard();
  cmd(["d1", "migrations", "apply", "DB", "--remote"]);
  requireSafe(
    !plan(e, history()).pending.length &&
      !query("PRAGMA foreign_key_check").length &&
      query("PRAGMA quick_check")[0]?.quick_check === "ok",
    "SCHEMA_VERIFY",
  );
  summary("Verified migration " + digest + " · backup reference " + e.BACKUP);
}
try {
  await temporary(run);
} catch (error) {
  console.error(
    "Operation stopped",
    /^[A-Z_]+$/.test(error.message) ? error.message : "CHECK_FAILED",
  );
  process.exitCode = 1;
}
