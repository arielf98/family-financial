# GitHub Actions release runbook

All [five workflows](../.github/workflows) and both [composite actions](../.github/actions) are implemented and locally checked. The [hosted CI check](https://github.com/arielf98/family-financial/actions/runs/51947208088) passed without Cloudflare credentials. No environment protection, deployment token or cloud release has been verified. Keep PREVIEW_ENABLED, PRODUCTION_ENABLED and AUTO_RELEASE unset or false. Only GitHub source review and CI are authorized. No Cloudflare publication is authorized. GitHub Actions is the sole release orchestrator. Protect main and use feature/* or fix/* pull requests. Disable Pages Git integration and Workers Builds.

The [release entry point](../scripts/ops/actions.mjs) checks the GitHub-hosted runner, repository name and ID before packaging, deploying or running remote database operations. Forks and native Cloudflare Git builds cannot enter that path. Environment restrictions and secret isolation remain mandatory. See the [single deployment path checklist](DEPLOYMENT.md#one-release-path).

## Workflow graph

| File in .github/workflows | Trigger and contract |
|---|---|
| ci.yml | pull_request targeting main, push to main, workflow_dispatch. Always emit a stable required check. On successful eligible push invoke deploy-production.yml as a reusable workflow with the tested SHA. For eligible PRs invoke the preview workflow after checks. |
| deploy-preview.yml | workflow_call after successful trusted same-repository PR CI. Isolated environment only. Skip forks, untrusted or bot PRs and any unapproved change to deployment tooling. |
| deploy-production.yml | workflow_call from successful push CI or authorized workflow_dispatch from main. The latter runs the identical checks on its own immutable SHA. Production disabled by default. |
| database-migration.yml | Manual main-only inspect or apply at the selected SHA. Verify local migration tests and production pending set. Require explicit approved digest and backup for changes. |
| database-backup.yml | Manual main-only encrypted export. No unencrypted artifact or log. Use the same production lock. |

## Verification and artifacts

The required check is CI / checks. Linux jobs use read-only contents, no persisted checkout credentials, pinned actions, Node 24.13.1, pnpm 11.25.0 and frozen installs. Only secret-free checks use pnpm caching. PR runs supersede earlier checks for the same PR. Only README.md, AGENTS.md and Markdown documentation may skip full work. An unknown base forces checks without promotion. Shared packages, specifications, lockfile, workflows, configuration and scripts are in scope.

The [quality action](../.github/actions/quality/action.yml) gates on the registry audit at high severity, lint, formatting, types, unit tests, local migrations, isolated integrations, both builds, encrypted recovery, release tests and Chromium. There is no continue-on-error. Preview and release checks create the target-specific static bundle in that same job after tests. The release API bundle is the one built for the browser suite. SHA-256 covers the allowed relative paths and every file's bytes. The receiving job validates the digest again. Artifacts are named by SHA and run attempt, retained one day. Rerun all jobs for a failed promotion. No test traces, SQL, test databases or browser state are uploaded. Local pnpm test:ops checks YAML, Bash syntax and selected invariants. Only hosted CI can establish Actions expression semantics, action availability and permissions.

## Preview

Eligibility requires explicit opt-in, a human owner, collaborator or member in the same repository, a main PR and no changes to deployment tooling or dependency manifests. Only a separately protected, isolated preview account may be used. Review workflow changes before granting any environment access. Skip previews if that cannot be assured. The publishing job checks out the trusted base SHA, disables lifecycle scripts and treats the received static bundle as untrusted. The allowlist excludes symlinks, functions, _worker.js, source maps and arbitrary files. It publishes a labeled synthetic summary with connect-src 'none' to pr-N. No staging API, D1, actual account login or production simulation is included. The validated URL goes to the job summary. No PR write permission is requested.

## Production

After separate approval, configure the [target and scoped credentials](DEPLOYMENT.md). Manual dispatch requires the exact current main SHA and reruns the entire quality action. Enable auto-release only after an approved first release and separate agreement. Eligible main pushes use the reusable workflow with the exact tested SHA. Never substitute a PR result. Releases, migration operations and encrypted backups share one msf-production job lock with queue max and no cancellation. The lock does not pause application writers. Coordinate a quiet window for database work. If a newer main revision appears, stale deployments stop. A partial rollout requires compatibility review.

1. Check out the immutable revision, use an uncached frozen install, retrieve only the same-run artifact, and verify its digest, target names, binding UUID and exact origins. Before each privileged operation compare HEAD and the latest main ref with the tested commit. Runner debugging is forbidden.
2. Query ordered D1 history. If any SQL is pending, use the [separate reviewed migration procedure](DATABASE_MIGRATIONS.md) before rerunning the release. Unknown or divergent history blocks release.
3. Publish the Worker bundle without rebuilding. Require matching health JSON and exact SHA before Pages. Upload verified static assets on branch main. Older clients must remain compatible during this interval.
4. Bounded GET probes verify UI title, CSP, version metadata, API version, CORS, no-store, session and private workspace rejection without data. No login, synthetic writes or financial mutation. Preserve release SHA, run, migration state, Worker version and Pages deployment URL in the job summary. Inspect partial failures and use the recovery checklist before retrying.

## GitHub controls

Protect main with required CI, reviewed PRs and restrictions on direct pushes, force pushes and deletion where supported. Require review of dependencies, workflows, scripts and migrations. Use protected production environment, main-only deployments, required reviewers and no self-review where available. GitHub Free private repositories have feature restrictions. If reviewers are unavailable, require authorized manual dispatch for sensitive operations, limit write access to trusted operators, and keep production secrets out of repositories where PR authors can modify jobs that receive them. Stop deployment until credentials are protected. No billing upgrade.

Default permissions empty or contents:read at job level. No pull_request_target execution of application code, no secrets:inherit, no production credentials on forks or PR checks. Never pass runtime secrets to Vite. Validate numeric IDs, SHAs, hostnames and inputs as data. Use minimal job-specific secrets, no shell tracing. Keep automation within the [cost plan](ARCHITECTURE.md).

References reviewed for implementation — [syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax), [reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows), [concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency), [secure use](https://docs.github.com/en/actions/reference/security/secure-use), [environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments). Verify plan support and available minutes, artifact storage and spend limits before enabling any jobs.
