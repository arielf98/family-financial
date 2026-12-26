import { build, context } from "esbuild";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { development, localOptions } from "./local.mjs";
import { root, requireSafe } from "./tools.mjs";
import { cloudflareBuild } from "./build-origin.mjs";

requireSafe(!cloudflareBuild(process.env), "CLOUDFLARE_GIT_BUILD_DISABLED");
const outfile = join(root, "apps/api/dist/index.js");
const options = {
  absWorkingDir: root,
  entryPoints: ["apps/api/src/index.ts"],
  outfile,
  bundle: true,
  format: "esm",
  platform: "browser",
  conditions: ["workerd", "worker"],
  target: "es2022",
  sourcemap: false,
};
if (process.argv[2] === "--dev") {
  process.umask(0o077);
  let mf;
  const ctx = await context({
    ...options,
    plugins: [
      {
        name: "local-worker",
        setup(plugin) {
          plugin.onEnd(async (result) => {
            if (result.errors.length) return;
            const opts = localOptions(development, true);
            if (mf) await mf.setOptions(opts);
            else mf = new Miniflare(opts);
            console.log("Local API", (await mf.ready).origin);
          });
        },
      },
    ],
  });
  async function stop() {
    await ctx.dispose();
    await mf?.dispose();
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  await ctx.watch();
} else {
  await build(options);
  const size = gzipSync(readFileSync(outfile)).length;
  requireSafe(size < 3 * 1024 * 1024, "WORKER_LIMIT");
  console.log("Worker bundle gzip bytes", size);
}
