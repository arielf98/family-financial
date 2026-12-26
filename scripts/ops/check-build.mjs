import { cloudflareBuild } from "./build-origin.mjs";

if (cloudflareBuild(process.env)) {
  console.error(
    "CLOUDFLARE_GIT_BUILD_DISABLED: disconnect native Git builds. Use GitHub Actions for deployment.",
  );
  process.exitCode = 1;
} else if (
  process.argv[2] === "local-worker" &&
  process.env.MSF_LOCAL_WORKER !== "1"
) {
  console.error(
    "LOCAL_CONFIG_ONLY: use pnpm dev:api or pnpm build:api. Deploy through GitHub Actions.",
  );
  process.exitCode = 1;
}
