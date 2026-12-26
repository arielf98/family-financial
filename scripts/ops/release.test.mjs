import { spawnSync } from "node:child_process";
import { requireActions } from "./build-origin.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  readFileSync,
  writeFileSync,
  symlinkSync,
  unlinkSync,
  appendFileSync,
} from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { temporary, root, files, wrangler, quiet } from "./tools.mjs";
import {
  config,
  authorize,
  pack,
  inspectBundle,
  smoke,
  plan,
  allowMigration,
} from "./policy.mjs";
const sha = "a".repeat(40),
  prior = "b".repeat(40);
const env = {
  GITHUB_SHA: sha,
  GITHUB_REF: "refs/heads/main",
  GITHUB_EVENT_NAME: "push",
  GITHUB_ACTIONS: "true",
  TASK: "release",
  TESTED_SHA: sha,
  AUTO: "true",
  ENABLED: "true",
  WORKER: "fixture-api",
  API: "https://fixture-api.example.workers.dev",
  APP: "https://fixture-client.pages.dev",
  PAGES: "fixture-client",
  DB_NAME: "fixture-db",
  DB_ID: "a0000000-0000-4000-8000-000000000001",
};
const flow = (file) =>
  readFileSync(join(root, ".github/workflows/" + file + ".yml"), "utf8");
test("CI success required before publishing, secrets isolated, same non-cancelling lock", () => {
  const ci = flow("ci");
  assert.equal(ci.match(/needs\.checks\.result == 'success'/g)?.length, 2);
  assert.doesNotMatch(ci, /secrets\.|continue-on-error|inherit/);
  assert.doesNotMatch(
    flow("deploy-preview"),
    /production|D1_|secrets.CLOUDFLARE/i,
  );
  for (const name of [
    "deploy-production",
    "database-migration",
    "database-backup",
  ]) {
    const source = flow(name);
    assert.match(source, /group: msf-production\s+queue: max/);
    assert.match(source, /github\.ref == 'refs\/heads\/main'/);
    assert.doesNotMatch(
      source,
      /cancel-in-progress|continue-on-error|secrets: inherit/,
    );
  }
  const production = flow("deploy-production");
  assert.match(production, /!cancelled\(\) && !failure\(\)/);
  assert.match(production, /needs.manual.result == 'success'/);
  assert.deepEqual(
    [...production.matchAll(/actions\.mjs (\w+)/g)].map((m) => m[1]),
    ["schema", "worker", "health", "pages", "smoke"],
  );
  assert.equal((flow("database-backup").match(/\/sealed\//g) || []).length, 2);
});
test("remote commands refuse local invocation, unapproved dispatch, skipped or stale builds", () => {
  authorize(env, sha, sha);
  for (const patch of [
    { GITHUB_ACTIONS: "false" },
    { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REF: "refs/heads/feature" },
    { AUTO: "false" },
    { TESTED_SHA: prior },
    { ENABLED: "false" },
    { RUNNER_DEBUG: "1" },
    { TASK: "backup" },
  ])
    assert.throws(() => authorize({ ...env, ...patch }, sha, sha));
  assert.throws(() => authorize(env, prior, sha));
  assert.throws(() => authorize(env, sha, prior));
  for (const patch of [
    { API: "http://localhost" },
    { APP: "https://pr-2.fixture-client.pages.dev" },
    { DB_ID: "00000000-0000-4000-8000-000000000001" },
    { WORKER: "other" },
  ])
    assert.throws(() => config({ ...env, ...patch }));
});
test("manual migration pins database, files, ordered history, backup and commit", () => {
  const state = files.slice(0, -1);
  const approved = {
    ...env,
    GITHUB_EVENT_NAME: "workflow_dispatch",
    CONFIRM: "APPLY",
    APPROVED: plan(env, state).digest,
    BACKUP: "e".repeat(64),
  };
  allowMigration(approved, state, false);
  allowMigration(
    { ...approved, APPROVED: plan(env, []).digest, BACKUP: "EMPTY" },
    [],
    true,
  );
  for (const patch of [
    { GITHUB_EVENT_NAME: "push" },
    { GITHUB_SHA: prior },
    { DB_ID: "other" },
    { CONFIRM: "" },
    { BACKUP: "EMPTY" },
    { APPROVED: "" },
  ])
    assert.throws(() =>
      allowMigration({ ...approved, ...patch }, state, false),
    );
  assert.throws(() => allowMigration(approved, files, false));
  assert.throws(() => plan(env, [files[1]]));
});
function build(dir, version) {
  const demo = version === "demo",
    web = join(dir, "static-" + version);
  quiet(
    join(root, "apps/web/node_modules/.bin/vite"),
    [
      "build",
      join(root, "apps/web"),
      "--outDir",
      web,
      "--mode",
      demo ? "demo" : "production",
    ],
    dir,
    demo ? {} : { MSF_RELEASE_API: env.API, MSF_RELEASE_SHA: version },
  );
  const folder = join(dir, version);
  pack(folder, demo, web);
  return folder;
}
test("real preview has no API, and rejects extra scripts, altered files and symlinks", () =>
  temporary((dir) => {
    const folder = build(dir, "demo"),
      check = () => inspectBundle(folder, "demo");
    const expected = check();
    const path = join(folder, "web/_worker.js");
    writeFileSync(path, "invalid");
    assert.throws(check);
    unlinkSync(path);
    symlinkSync(
      join(folder, "web/index.html"),
      join(folder, "web/assets/link.js"),
    );
    assert.throws(check);
    unlinkSync(join(folder, "web/assets/link.js"));
    appendFileSync(join(folder, "web/index.html"), " ");
    assert.notEqual(check(), expected);
  }));
test("dry-run a production bundle, test private routes, rehearse partial release and rollback locally", () =>
  temporary(async (dir) => {
    const current = build(dir, sha),
      last = build(dir, prior);
    const hash = inspectBundle(current, sha, env.API);
    assert.notEqual(hash, inspectBundle(last, prior, env.API));
    assert.throws(() => inspectBundle(current, prior, env.API));
    writeFileSync(join(current, "wrangler.json"), JSON.stringify(config(env)));
    quiet(
      wrangler,
      ["deploy", "--dry-run", "--no-bundle", "--outdir", join(dir, "dry")],
      current,
    );
    let site = last;
    async function run(version, fn) {
      const mf = new Miniflare(
        convertV4MiniflareOptions({
          host: "127.0.0.1",
          cf: false,
          logRequests: false,
          modules: true,
          modulesRoot: dir,
          scriptPath: join(version === sha ? current : last, "index.js"),
          compatibilityDate: "2026-12-16",
          d1Databases: ["DB"],
          bindings: config({ ...env, GITHUB_SHA: version }).vars,
        }),
      );
      try {
        await fn(async (url, init) => {
          if (url.startsWith(env.API))
            return mf.dispatchFetch(url, { headers: init.headers });
          const path = new URL(url).pathname;
          return new globalThis.Response(
            readFileSync(
              join(site, "web", path === "/" ? "index.html" : "version.json"),
            ),
            {
              headers: {
                "x-content-type-options": "nosniff",
                "content-security-policy": readFileSync(
                  join(site, "web/_headers"),
                  "utf8",
                )
                  .split("Content-Security-Policy: ")[1]
                  .split("\n")[0],
              },
            },
          );
        }, mf);
      } finally {
        await mf.dispose();
      }
    }
    await run(sha, async (request, mf) => {
      assert.equal(
        (
          await mf.dispatchFetch(env.API + "/health", {
            headers: { Origin: "https://other.pages.dev" },
          })
        ).status,
        403,
      );
      assert.equal(
        (await mf.dispatchFetch("https://other.example.workers.dev/health"))
          .status,
        503,
      );
      await smoke(env, false, request);
      await assert.rejects(smoke(env, true, request), /WEB_VERSION/);
      site = current;
      await smoke(env, true, request);
      await assert.rejects(
        smoke(env, true, (url, init) =>
          url.includes("/session")
            ? new globalThis.Response("{}")
            : request(url, init),
        ),
        /HTTP_STATUS/,
      );
    });
    // Explicitly switch both artifacts back. No schema call or database rewind.
    site = last;
    await run(prior, async (request) => {
      await assert.rejects(smoke(env, false, request), /API_VERSION/);
      await smoke({ ...env, GITHUB_SHA: prior }, true, request);
    });
  }));

test("only this repository's GitHub-hosted runners can enter the release script", () => {
  const source = {
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY_ID: "1505285770",
    GITHUB_REPOSITORY: "arielf98/family-financial",
    RUNNER_ENVIRONMENT: "github-hosted",
  };
  requireActions(source);
  for (const other of [
    { WORKERS_CI: "1" },
    { CF_PAGES: "1" },
    { RUNNER_DEBUG: "1" },
    { GITHUB_ACTIONS: "false" },
    { GITHUB_REPOSITORY_ID: "1" },
    { GITHUB_REPOSITORY: "fork/family-financial" },
    { RUNNER_ENVIRONMENT: "self-hosted" },
  ]) {
    assert.throws(
      () => requireActions({ ...source, ...other }),
      /ACTIONS_ONLY/,
    );
  }
});
test("native Git builds stop before publication and the local Wrangler config requires the development scripts", () => {
  const run = (extra, ...args) =>
    spawnSync(
      process.execPath,
      [join(root, "scripts/ops/check-build.mjs"), ...args],
      { env: extra, encoding: "utf8" },
    );
  for (const extra of [
    { WORKERS_CI: "1" },
    { WORKERS_CI_BUILD_UUID: "example" },
    { WORKERS_CI_BRANCH: "main" },
    { CF_PAGES: "1" },
    { CF_PAGES_COMMIT_SHA: sha },
  ]) {
    const result = run({ ...extra, MSF_LOCAL_WORKER: "1" }, "local-worker");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CLOUDFLARE_GIT_BUILD_DISABLED/);
  }
  assert.equal(run({}, "local-worker").status, 1);
  assert.equal(run({ MSF_LOCAL_WORKER: "1" }, "local-worker").status, 0);
  assert.equal(run({}).status, 0);
  assert.match(
    readFileSync(join(root, "apps/api/wrangler.jsonc"), "utf8"),
    /check-build\.mjs local-worker/,
  );
  assert.match(
    JSON.parse(readFileSync(join(root, "apps/web/package.json"), "utf8"))
      .scripts.build,
    /check-build\.mjs && vite build/,
  );
});
