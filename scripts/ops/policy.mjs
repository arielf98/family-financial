import {
  readdirSync,
  readFileSync,
  statSync,
  lstatSync,
  cpSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import {
  root,
  sha,
  checksum,
  files,
  migrations,
  requireSafe,
} from "./tools.mjs";

const label = /^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/;
export const validName = (name) => typeof name === "string" && label.test(name);
export function config(env) {
  const {
    WORKER: name,
    PAGES: pages,
    DB_ID: database_id,
    DB_NAME: database_name,
    API: API_ORIGIN,
    APP: APP_ORIGIN,
    GITHUB_SHA: VERSION,
  } = env;
  requireSafe(
    [name, pages, database_name].every(validName) &&
      !/^(msf-local|msf-drill)$/.test(database_name) &&
      name !== "msf-local",
    "TARGET_NAME",
  );
  requireSafe(
    /^[0-9a-f]{40}$/.test(VERSION) &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(database_id) &&
      !database_id.startsWith("00000000-"),
    "TARGET_ID",
  );
  requireSafe(
    APP_ORIGIN === "https://" + pages + ".pages.dev" &&
      /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(API_ORIGIN) &&
      API_ORIGIN.startsWith("https://" + name + "."),
    "ORIGIN_MISMATCH",
  );
  return {
    name,
    main: "index.js",
    compatibility_date: "2026-12-16",
    workers_dev: true,
    preview_urls: false,
    send_metrics: false,
    vars: { VERSION, APP_ORIGIN, API_ORIGIN },
    d1_databases: [
      {
        binding: "DB",
        database_id,
        database_name,
        migrations_dir: "migrations",
      },
    ],
  };
}
export function authorize(env, head, checkout) {
  const { GITHUB_EVENT_NAME: event, GITHUB_SHA: sha } = env;
  requireSafe(
    env.GITHUB_ACTIONS === "true" &&
      env.ENABLED === "true" &&
      env.GITHUB_REF === "refs/heads/main" &&
      env.RUNNER_DEBUG !== "1",
    "DISABLED",
  );
  requireSafe(
    /^[a-f0-9]{40}$/.test(sha) &&
      sha === head &&
      sha === checkout &&
      sha === env.TESTED_SHA,
    "STALE_RELEASE",
  );
  requireSafe(
    event === "workflow_dispatch" ||
      (event === "push" && env.AUTO === "true" && env.TASK === "release"),
    "EVENT",
  );
}
export function plan(env, applied) {
  requireSafe(
    applied.length <= files.length && applied.every((s, i) => s === files[i]),
    "UNKNOWN_HISTORY",
  );
  const digest = sha(
    JSON.stringify([
      env.GITHUB_SHA,
      env.DB_ID,
      applied,
      files.map((f) => [f, checksum(join(migrations, f))]),
    ]),
  );
  return { digest, pending: files.slice(applied.length) };
}
export function allowMigration(env, applied, empty) {
  const { digest, pending } = plan(env, applied);
  requireSafe(
    env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
      env.APPROVED === digest &&
      env.CONFIRM === "APPLY" &&
      pending.length,
    "APPROVAL_REQUIRED",
  );
  requireSafe(
    empty
      ? env.BACKUP === "EMPTY"
      : /^[a-f0-9]{64}$/.test(env.BACKUP) && env.BACKUP !== digest,
    "BACKUP_REQUIRED",
  );
  for (const f of pending)
    requireSafe(
      !/\b(?:DROP|DELETE|TRUNCATE|REPLACE|ATTACH|DETACH|VACUUM)\b/i.test(
        readFileSync(join(migrations, f), "utf8").replace(
          /ON DELETE (?:CASCADE|RESTRICT|NO ACTION|SET NULL)/gi,
          "",
        ),
      ),
      "MANUAL_SCHEMA_REVIEW",
    );
}
export function pack(
  folder,
  demo = false,
  web = join(root, "apps/web", demo ? "dist-demo" : "dist"),
) {
  mkdirSync(folder);
  cpSync(web, join(folder, "web"), { recursive: true });
  if (!demo)
    copyFileSync(
      join(root, "apps/api/dist/index.js"),
      join(folder, "index.js"),
    );
}
export function inspectBundle(folder, version, api) {
  const demo = version === "demo",
    entries = [];
  const visit = (dir) => {
    requireSafe(lstatSync(dir).isDirectory(), "DIRECTORY_REQUIRED");
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name),
        file = relative(folder, path),
        st = lstatSync(path);
      if (st.isDirectory() && ["web", "web/assets"].includes(file)) {
        visit(path);
        continue;
      }
      requireSafe(
        st.isFile() &&
          st.size > 0 &&
          st.size < 25 * 1024 * 1024 &&
          entries.length < 500,
        "ASSET_LIMIT",
      );
      const common =
        /^web\/(index\.html|_headers|version\.json|assets\/(?:reader\.worker-|)[a-zA-Z0-9_-]+\.(css|js|woff2))$/;
      const prod =
        /^(index\.js|web\/(manifest\.webmanifest|home(192|512)\.png|offline-v1\.html|sw\.js))$/;
      requireSafe(
        common.test(file) || (!demo && prod.test(file)),
        "ASSET_NAME",
      );
      entries.push([file, checksum(path)]);
    }
  };
  visit(folder);
  const read = (file) => readFileSync(join(folder, "web", file), "utf8");
  requireSafe(
    JSON.parse(read("version.json")).version === version &&
      read("index.html").includes("My Small Family"),
    "WEB_VERSION",
  );
  requireSafe(
    read("_headers").includes(
      "connect-src " + (demo ? "'none'" : "'self' " + api) + ";",
    ),
    "CSP",
  );
  if (!demo) {
    const worker = join(folder, "index.js");
    requireSafe(
      statSync(worker).size < 10 * 1024 * 1024 &&
        gzipSync(readFileSync(worker)).length < 3 * 1024 * 1024,
      "WORKER_LIMIT",
    );
    requireSafe(
      entries.some(
        ([f]) =>
          f.startsWith("web/assets/") &&
          f.endsWith(".js") &&
          readFileSync(join(folder, f), "utf8").includes(api),
      ),
      "API_BUILD",
    );
  }
  return sha(JSON.stringify(entries));
}
export async function smoke(env, web, request = globalThis.fetch) {
  const get = async (url, status = 200) => {
    const r = await request(url, {
      redirect: "error",
      cache: "no-store",
      headers: { Origin: env.APP },
      signal: globalThis.AbortSignal.timeout(8000),
    });
    requireSafe(
      r.status === status &&
        r.headers.get("x-content-type-options") === "nosniff",
      "HTTP_STATUS",
    );
    if (url.startsWith(env.API + "/"))
      requireSafe(
        r.headers.get("cache-control") === "no-store" &&
          r.headers.get("access-control-allow-origin") === env.APP &&
          r.headers.get("content-type")?.startsWith("application/json"),
        "API_HEADERS",
      );
    return r;
  };
  const h = await (await get(env.API + "/health")).json();
  requireSafe(h.status === "ok" && h.version === env.GITHUB_SHA, "API_VERSION");
  if (!web) return;
  for (const path of [
    "auth/session",
    "workspaces/00000000-0000-4000-8000-000000000000/foundation",
  ]) {
    const denied = await (await get(env.API + "/api/v1/" + path, 401)).json();
    requireSafe(
      denied.error?.code === "AUTH_REQUIRED" && !("data" in denied),
      "PRIVATE_DATA",
    );
  }
  const page = await get(env.APP + "/");
  requireSafe(
    page.headers
      .get("content-security-policy")
      ?.includes("connect-src 'self' " + env.API + ";") &&
      (await page.text()).includes("My Small Family"),
    "WEB_SMOKE",
  );
  requireSafe(
    (await (await get(env.APP + "/version.json")).json()).version ===
      env.GITHUB_SHA,
    "WEB_VERSION",
  );
}
