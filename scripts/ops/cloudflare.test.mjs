import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cloudflare } from "./cloudflare.mjs";
import { config } from "./policy.mjs";
import { temporary, files } from "./tools.mjs";
import { migrationBatch } from "./schema.mjs";
const env = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: "arielf98/family-financial",
  GITHUB_REPOSITORY_ID: "1505285770",
  RUNNER_ENVIRONMENT: "github-hosted",
  GITHUB_SHA: "a".repeat(40),
  CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
  CLOUDFLARE_API_TOKEN: "synthetic".repeat(4),
  DB_ID: "a0000000-0000-4000-8000-000000000001",
  DB_NAME: "sample-db",
  PAGES: "sample-web",
  WORKER: "sample-worker",
  APP: "https://sample-web.pages.dev",
  API: "https://sample-worker.example.workers.dev",
};
const ok = (result) => globalThis.Response.json({ success: true, result });
const account = "/client/v4/accounts/" + env.CLOUDFLARE_ACCOUNT_ID;
const transport = (handler) => (url, init) => {
  const parsed = new URL(url);
  assert.equal(init.redirect, "error");
  assert.equal(parsed.origin, "https://api.cloudflare.com");
  const asset = parsed.pathname.startsWith("/client/v4/pages/assets/");
  assert.equal(
    init.headers.Authorization,
    "Bearer " + (asset ? "temporary".repeat(4) : env.CLOUDFLARE_API_TOKEN),
  );
  assert.ok(asset || parsed.pathname.startsWith(account + "/"));
  return handler(parsed.pathname, init);
};
test("REST deployment requires the approved runner and Worker hostname settings", () =>
  temporary(async (dir) => {
    assert.throws(
      () => cloudflare({ ...env, GITHUB_ACTIONS: "false" }),
      /ACTIONS_ONLY/,
    );
    const cfg = config(env);
    writeFileSync(join(dir, "index.js"), "export default {}");
    const bad = cloudflare(
      env,
      transport(() => ok({ enabled: true, previews_enabled: true })),
    );
    await assert.rejects(bad.worker(cfg, dir), /WORKER_SUBDOMAIN/);
    let uploaded = false;
    const client = cloudflare(
      env,
      transport((path, { method, body }) => {
        if (path.endsWith("/subdomain"))
          return ok({ enabled: true, previews_enabled: false });
        assert.equal(method, "PUT");
        assert.equal(path, account + "/workers/scripts/" + env.WORKER);
        const metadata = JSON.parse(body.get("metadata"));
        assert.equal(metadata.main_module, "index.js");
        assert.equal(
          body.get("index.js").type,
          "application/javascript+module",
        );
        assert.deepEqual(metadata.bindings[0], {
          name: "DB",
          type: "d1",
          id: env.DB_ID,
        });
        assert.equal(
          metadata.bindings.find((x) => x.name === "VERSION").text,
          env.GITHUB_SHA,
        );
        uploaded = true;
        return ok({ id: env.WORKER });
      }),
    );
    assert.equal(await client.worker(cfg, dir), env.WORKER);
    assert.ok(uploaded);
  }));
test("Pages Direct Upload rejects Git projects and separates temporary asset credentials", () =>
  temporary(async (dir) => {
    const web = join(dir, "web");
    mkdirSync(web);
    writeFileSync(
      join(web, "_headers"),
      "/*\n  X-Content-Type-Options: nosniff",
    );
    writeFileSync(join(web, "index.html"), "Synthetic");
    const project = {
      name: env.PAGES,
      production_branch: "main",
      subdomain: env.PAGES + ".pages.dev",
    };
    const bad = cloudflare(
      env,
      transport(() => ok({ ...project, source: { type: "github" } })),
    );
    await assert.rejects(bad.pages(dir, "main"), /PAGES_TARGET/);
    const result = "https://abc." + project.subdomain;
    let key;
    const client = cloudflare(
      env,
      transport((path, { body }) => {
        if (path.endsWith("/upload-token"))
          return ok({ jwt: "temporary".repeat(4) });
        if (path.endsWith("/check-missing")) return ok(JSON.parse(body).hashes);
        if (path.endsWith("/upload")) {
          const [file] = JSON.parse(body);
          assert.equal(
            Buffer.from(file.value, "base64").toString(),
            "Synthetic",
          );
          assert.match(file.key, /^[a-f0-9]{32}$/);
          key = file.key;
          return ok(null);
        }
        if (path.endsWith("/upsert-hashes")) {
          assert.deepEqual(JSON.parse(body).hashes, [key]);
          return ok(null);
        }
        if (path.endsWith("/deployments")) {
          assert.equal(body.get("branch"), "pr-3");
          assert.equal(body.get("commit_hash"), env.GITHUB_SHA);
          assert.ok(body.has("_headers"));
          assert.deepEqual(JSON.parse(body.get("manifest")), {
            "/index.html": key,
          });
          return ok({
            id: env.DB_ID,
            url: result,
            environment: "preview",
            latest_stage: { name: "deploy", status: "success" },
          });
        }
        return ok(project);
      }),
    );
    assert.equal(await client.pages(dir, "pr-3"), result);
  }));
test("D1 verifies target, batches history with SQL and rejects partial or failed results", async () => {
  await assert.rejects(
    cloudflare(
      env,
      transport(() => ok({ uuid: env.DB_ID, name: "different" })),
    ).verifyDatabase(),
    /DATABASE_MISMATCH/,
  );
  const batch = migrationBatch(files[0]);
  const client = cloudflare(
    env,
    transport((path, { body }) => {
      if (path.endsWith("/query")) {
        const request = JSON.parse(body);
        assert.deepEqual(request.batch.at(-1).params, [files[0]]);
        return ok(request.batch.map(() => ({ success: true, results: [] })));
      }
      return ok({ uuid: env.DB_ID, name: env.DB_NAME });
    }),
  );
  await client.verifyDatabase();
  await client.query(batch);
  for (const invalid of [
    [{ success: true, results: [] }],
    batch.map((_, i) => ({ success: i !== 1, results: [] })),
  ]) {
    await assert.rejects(
      cloudflare(
        env,
        transport(() => ok(invalid)),
      ).query(batch),
      /D1_RESPONSE/,
    );
  }
});
test("D1 signed export stays bounded, rejects other hosts and omits account credentials", () =>
  temporary(async (dir) => {
    const path = join(dir, "export.sql");
    const response = (signed_url) =>
      ok({ status: "complete", success: true, result: { signed_url } });
    await assert.rejects(
      cloudflare(
        env,
        transport(() => response("https://example.invalid/export")),
      ).exportData(path),
      /EXPORT_ORIGIN/,
    );
    const client = cloudflare(env, (url, init) => {
      if (typeof url === "string")
        return response("https://example.r2.cloudflarestorage.com/fixture");
      assert.equal(init.headers, undefined);
      assert.equal(init.redirect, "error");
      return new globalThis.Response("synthetic");
    });
    await client.exportData(path);
    assert.equal(readFileSync(path, "utf8"), "synthetic");
  }));
