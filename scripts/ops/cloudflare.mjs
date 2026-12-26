import {
  readFileSync,
  readdirSync,
  openSync,
  closeSync,
  writeFileSync,
} from "node:fs";
import { join, extname } from "node:path";
import { Blob } from "node:buffer";
const { FormData, AbortSignal } = globalThis;
import { setTimeout as wait } from "node:timers/promises";
import { blake3 } from "@noble/hashes/blake3.js";
import { requireSafe } from "./tools.mjs";
import { validName } from "./policy.mjs";
import { requireActions } from "./build-origin.mjs";

const mime = {
  js: "text/javascript",
  html: "text/html",
  css: "text/css",
  json: "application/json",
  webmanifest: "application/manifest+json",
  woff2: "font/woff2",
  png: "image/png",
};
const apiRoot = "https://api.cloudflare.com/client/v4";
export function cloudflare(env, request = globalThis.fetch) {
  requireActions(env);
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  requireSafe(
    /^[a-f0-9]{32}$/.test(account) &&
      typeof token === "string" &&
      token.length >= 20,
    "CREDENTIAL_REQUIRED",
  );
  const base = "/accounts/" + account;
  async function api(path, body, method = body ? "POST" : "GET", jwt) {
    const headers = { Authorization: "Bearer " + (jwt ?? token) };
    if (body && !(body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const response = await request(apiRoot + (jwt ? "" : base) + path, {
      method,
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
    requireSafe(response.ok, "CLOUDFLARE_HTTP");
    const json = await response.json();
    requireSafe(json.success === true, "CLOUDFLARE_RESPONSE");
    return json.result;
  }
  const db = "/d1/database/" + env.DB_ID;
  async function verifyDatabase() {
    requireSafe(/^[0-9a-f-]{36}$/.test(env.DB_ID), "TARGET_ID");
    const target = await api(db);
    requireSafe(
      target.uuid === env.DB_ID && target.name === env.DB_NAME,
      "DATABASE_MISMATCH",
    );
  }
  async function query(input) {
    const batch = Array.isArray(input) ? input : [{ sql: input }];
    const result = await api(db + "/query", { batch });
    requireSafe(
      Array.isArray(result) &&
        result.length === batch.length &&
        result.every((r) => r.success === true && Array.isArray(r.results)),
      "D1_RESPONSE",
    );
    return result[0].results;
  }
  async function exportData(file) {
    let bookmark;
    for (let i = 0; i < 100; i++) {
      const out = await api(db + "/export", {
        output_format: "polling",
        current_bookmark: bookmark,
      });
      requireSafe(out.success && out.status !== "error", "D1_EXPORT");
      if (out.status === "complete") {
        const url = new URL(out.result.signed_url);
        requireSafe(
          url.protocol === "https:" &&
            !url.username &&
            !url.password &&
            !url.port &&
            url.hostname.endsWith(".r2.cloudflarestorage.com"),
          "EXPORT_ORIGIN",
        );
        // Never send the account token to the signed storage URL.
        const r = await request(url, {
          redirect: "error",
          signal: AbortSignal.timeout(120000),
        });
        requireSafe(r.ok && r.body, "EXPORT_DOWNLOAD");
        const fd = openSync(file, "wx", 0o600);
        let size = 0;
        try {
          for await (const chunk of r.body) {
            size += chunk.byteLength;
            requireSafe(size <= 128 * 1024 * 1024, "EXPORT_SIZE");
            writeFileSync(fd, chunk);
          }
        } finally {
          closeSync(fd);
        }
        return;
      }
      requireSafe(out.at_bookmark, "BOOKMARK_REQUIRED");
      bookmark = out.at_bookmark;
      await wait(2000);
    }
    throw Error("EXPORT_TIMEOUT");
  }
  async function worker(cfg, folder) {
    requireSafe(validName(cfg.name), "WORKER_NAME");
    const path = "/workers/scripts/" + cfg.name;
    const settings = await api(path + "/subdomain");
    requireSafe(
      settings.enabled === true && settings.previews_enabled === false,
      "WORKER_SUBDOMAIN",
    );
    const data = new FormData();
    data.set(
      "metadata",
      JSON.stringify({
        main_module: "index.js",
        compatibility_date: cfg.compatibility_date,
        bindings: [
          { type: "d1", name: "DB", id: cfg.database_id },
          ...Object.entries(cfg.vars).map(([name, text]) => ({
            type: "plain_text",
            name,
            text,
          })),
        ],
        keep_bindings: ["secret_text"],
      }),
    );
    data.set(
      "index.js",
      new Blob([readFileSync(join(folder, "index.js"))], {
        type: "application/javascript+module",
      }),
      "index.js",
    );
    const result = await api(path, data, "PUT");
    requireSafe(
      result?.id === cfg.name || result?.deployment_id,
      "WORKER_RESULT",
    );
    return /^[0-9a-f-]{36}$/.test(result.deployment_id)
      ? result.deployment_id
      : cfg.name;
  }
  async function pages(folder, branch) {
    const project = env.PAGES;
    requireSafe(
      validName(project) && /^(main|pr-[1-9][0-9]*)$/.test(branch),
      "PAGES_NAME",
    );
    const path = "/pages/projects/" + project;
    const target = await api(path);
    requireSafe(
      target.name === project &&
        !target.source &&
        target.production_branch === "main" &&
        target.subdomain === project + ".pages.dev",
      "PAGES_TARGET",
    );
    const { jwt } = await api(path + "/upload-token");
    requireSafe(typeof jwt === "string" && jwt.length > 20, "PAGES_AUTH");
    const web = join(folder, "web"),
      manifest = {},
      assets = new Map();
    for (const file of readdirSync(web, { recursive: true })) {
      if (file === "assets" || file === "_headers") continue;
      const extension = extname(file).slice(1),
        contentType = mime[extension];
      requireSafe(contentType, "PAGES_TYPE");
      const value = readFileSync(join(web, file)).toString("base64");
      const key = Buffer.from(blake3(Buffer.from(value + extension)))
        .toString("hex")
        .slice(0, 32);
      manifest["/" + file] = key;
      assets.set(key, { key, value, metadata: { contentType }, base64: true });
    }
    const hashes = [...assets.keys()];
    const missing = await api(
      "/pages/assets/check-missing",
      { hashes },
      "POST",
      jwt,
    );
    requireSafe(
      Array.isArray(missing) &&
        missing.length <= hashes.length &&
        missing.every((key) => assets.has(key)),
      "PAGES_HASHES",
    );
    for (const key of missing)
      await api("/pages/assets/upload", [assets.get(key)], "POST", jwt);
    await api("/pages/assets/upsert-hashes", { hashes }, "POST", jwt);
    const form = new FormData();
    form.set("manifest", JSON.stringify(manifest));
    form.set(
      "_headers",
      new Blob([readFileSync(join(web, "_headers"))]),
      "_headers",
    );
    form.set("branch", branch);
    form.set("commit_hash", env.GITHUB_SHA);
    let d = await api(path + "/deployments", form);
    requireSafe(/^[a-f0-9-]{36}$/.test(d.id), "PAGES_ID");
    const statusPath = path + "/deployments/" + d.id;
    for (let i = 0; i < 45; i++) {
      if (
        d.latest_stage?.name === "deploy" &&
        d.latest_stage.status === "success"
      ) {
        requireSafe(
          d.environment === (branch === "main" ? "production" : "preview") &&
            /^https:\/\/[a-z0-9]+\.[a-z0-9-]+\.pages\.dev$/.test(d.url) &&
            d.url.endsWith("." + project + ".pages.dev"),
          "PAGES_RESULT",
        );
        return d.url;
      }
      requireSafe(
        !["failure", "canceled"].includes(d.latest_stage?.status),
        "PAGES_DEPLOY",
      );
      await wait(2000);
      d = await api(statusPath);
    }
    throw Error("PAGES_TIMEOUT");
  }
  return { query, verifyDatabase, worker, pages, exportData };
}
