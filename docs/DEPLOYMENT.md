# Deployment runbook · disabled by default

The workflow files have local verification only. No resources have been created. Never execute the first production release without a separate explicit approval.

## Bootstrap

1. Confirm GitHub target and visibility, restrict write access, enable MFA, set branch and Actions controls per [CI/CD](CI_CD.md). Confirm Cloudflare Free and available quotas. No domain purchase. Choose the permanent authentication origin before user enrollment.
2. From apps/api after approval, use pnpm exec wrangler d1 create <database-name> with distinct names per environment. Record the exact database UUID. Set DB binding and migrations_dir relative to apps/api/wrangler.jsonc pointing at packages/database/migrations. Use explicit environments, never automatic creation or remote binding during local development. Generate and validate production config from reviewed non-sensitive variables. Reject missing or placeholder IDs, mismatched names and unexpected routes. Generate Worker types from the actual config.
3. Use a separate directory for Pages commands. Create a Direct Upload project with pnpm exec wrangler pages project create <project> --production-branch main. No Git build connection. Publish apps/web/dist only. Keep SPA fallback and test a deep link. Configure build-specific CSP and explicit API URL. Do not bundle .env files.
4. Declare one Hono Worker with a reviewed compatibility date, environment-specific DB and APP_ORIGIN from PUBLIC_APP_ORIGIN, no unneeded routes. Restrict alternative hostnames. Configure runtime secrets in Cloudflare secret storage, e.g. BETTER_AUTH_SECRET if selected. Treat Worker creation and secret changes as release operations. Verify the first provisioning procedure on synthetic staging before authorizing production traffic.
5. Use separate tokens with account scope, short lifetimes and rotation. In Cloudflare create a custom API token, choose only the target account and operations below, restrict resources further where supported. Never use the Global API Key. Test each token against synthetic resources. Never paste tokens into source, chat, CLI flags, screenshots or logs.

| Operation | Permission for the selected resource |
|---|---|
| Direct Upload | Account → Cloudflare Pages → Edit, or account-owned Pages Write. Account-wide access requires isolating preview from production. |
| Existing Worker deploy or rollback | Workers Editor scoped to that Worker where available. Legacy Account → Workers Scripts → Edit is broader. Initial Worker creation needs Workers product Admin separately. No ongoing admin permission. |
| D1 status | Account → D1 → Read for inspection only |
| D1 provisioning, migration, import and export | Account → D1 → Edit / D1 Write. Separate backup token. A bound Worker deployment by itself does not require D1 management permission. |
| Change a Worker route or custom domain | Only when explicitly approved, add Zone → Workers Routes → Write for the affected zone. Keep out of normal release credentials. |

Set protected GitHub secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID per environment or operation. Use dedicated secret names for separate tokens and map the appropriate token into Wrangler's environment only for that step. Keep runtime session and agent secrets out of GitHub. Set non-secret variables CLOUDFLARE_PAGES_PROJECT_NAME, CLOUDFLARE_WORKER_NAME, PRODUCTION_API_URL, STAGING_API_URL when available, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_D1_DATABASE_NAME, PUBLIC_APP_ORIGIN and a default-off production switch. Use an independently verified public backup recipient key. Never store its private counterpart in Actions.

## Release configuration

Use repository variables PRODUCTION_ENABLED, AUTO_RELEASE and PREVIEW_ENABLED, all default off. Set the public build input PRODUCTION_API_URL at repository level. In the production environment bind the remaining names above to a single pre-provisioned target. PUBLIC_APP_ORIGIN must be the exact main project HTTPS pages.dev address and PRODUCTION_API_URL must match the Worker name and the permanent workers.dev subdomain. No trailing slash. Keep the same exact API URL across check and deploy jobs. Production secrets are CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN for the Worker, PAGES_TOKEN, D1_READ_TOKEN, D1_MIGRATION_TOKEN, D1_BACKUP_TOKEN and the armored BACKUP_PUBLIC_KEY. Pin BACKUP_FINGERPRINT as a separately reviewed variable. Use a separate preview environment with PREVIEW_PAGES_PROJECT, PREVIEW_ACCOUNT_ID and PREVIEW_PAGES_TOKEN in a different account. No staging API is referenced.

The [Actions entry point](../scripts/ops/actions.mjs) generates temporary Wrangler JSON for the exact SHA. Local wrangler.jsonc is never used remotely. Only the verified index.js is published with deploy --no-bundle. Direct Upload uses a separate clean directory. Production, migrations and backups share the same lock. Use the [CI runbook](CI_CD.md) for gates. No direct shell deployment is authorized. Manual redeployment accepts a reviewed current main commit. For a prior compatible tree, submit a reviewed revert through main and rerun CI. The local rollback rehearsal switches two differently stamped artifacts built from the same code. Provider rollback and historic schema compatibility remain unverified.

## Release checklist and rollback

- [ ] First release explicitly authorized, tested commit matches main, no unresolved security or correctness failures, signed-off auth measurements and origin matrix.
- [ ] Confirm free usage, secrets, target resources, restore rehearsal, reviewed migrations, previous compatible release and rollback owner.
- [ ] Serialize migration, Worker, health, Pages, smoke and release summary. Verify running frontend and Worker versions, health, private route rejection and no financial mutations.
- [ ] On failure pause new releases. If Pages fails after Worker success, retain the compatible Worker while diagnosing. For a bad UI restore the prior verified production Pages deployment through a controlled recovery operation. Preview deployments are ineligible.
- [ ] For backend regression select a verified compatible Worker version via Wrangler rollback in an authorized recovery workflow. Check bindings, secrets and schema first. Verify health, authorization and UI compatibility again. If rollback is incompatible, deploy a forward correction via CI.
- [ ] D1 never rolls back implicitly. Follow [database recovery](BACKUP_RECOVERY.md) under separate authorization. Record the incident, release IDs and outcome.

References — [Pages Direct Upload](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/), [Pages CLI](https://developers.cloudflare.com/workers/wrangler/commands/pages/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [Worker commands](https://developers.cloudflare.com/workers/wrangler/commands/workers/), [roles](https://developers.cloudflare.com/workers/authorization/workers/), [token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/), [Pages rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/) and [Worker rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
