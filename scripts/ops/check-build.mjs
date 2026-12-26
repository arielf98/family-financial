import { cloudflareBuild } from "./build-origin.mjs";

if (cloudflareBuild(process.env)) {
  console.error(
    "CLOUDFLARE_GIT_BUILD_DISABLED: disconnect native Git builds. Use GitHub Actions for deployment.",
  );
  process.exitCode = 1;
}
