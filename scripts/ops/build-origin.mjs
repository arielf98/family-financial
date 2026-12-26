// A connected Git build must fail before Cloudflare runs its configured deploy command.
export const cloudflareBuild = (env) =>
  [
    "WORKERS_CI",
    "WORKERS_CI_BUILD_UUID",
    "WORKERS_CI_BRANCH",
    "CF_PAGES",
    "CF_PAGES_COMMIT_SHA",
  ].some((key) => Boolean(env[key]));

export function requireActions(env) {
  if (
    cloudflareBuild(env) ||
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REPOSITORY !== "arielf98/family-financial" ||
    env.GITHUB_REPOSITORY_ID !== "1505285770" ||
    env.RUNNER_ENVIRONMENT !== "github-hosted" ||
    env.RUNNER_DEBUG === "1"
  ) {
    throw Error("ACTIONS_ONLY");
  }
}
