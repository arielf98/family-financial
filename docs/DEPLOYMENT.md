# Deployment proposal · inactive

Commands below describe future operator and GitHub Actions steps after scaffolding, pinned CLI validation and authorization. No resources have been created. Never execute the first production release without a separate explicit approval.

## Bootstrap

1. Confirm GitHub target and visibility, restrict write access, enable MFA, set branch and Actions controls per [CI/CD](CI_CD.md). Confirm Cloudflare Free and available quotas. No domain purchase. Choose the permanent authentication origin before user enrollment.
2. From apps/api after approval, use pnpm exec wrangler d1 create <database-name> with distinct names per environment. Record the exact database UUID. Set DB binding and migrations_dir relative to apps/api/wrangler.jsonc pointing at packages/database/migrations. Use explicit environments, never automatic creation or remote binding during local development. Generate and validate production config from reviewed non-sensitive variables. Reject missing or placeholder IDs, mismatched names and unexpected routes. Generate Worker types from the actual config.
3. Use a separate directory for Pages commands. Create a Direct Upload project with pnpm exec wrangler pages project create <project> --production-branch main. No Git build connection. Publish apps/web/dist only. Keep SPA fallback and test a deep link. Configure build-specific CSP and explicit API URL. Do not bundle .env files.
4. Declare one Hono Worker with a reviewed compatibility date, environment-specific DB and PUBLIC_APP_ORIGIN, no unneeded routes. Restrict alternative hostnames. Configure runtime secrets in Cloudflare secret storage, e.g. BETTER_AUTH_SECRET if selected. Treat Worker creation and secret changes as release operations. Verify the first provisioning procedure on synthetic staging before authorizing production traffic.
5. Use separate tokens with account scope, short lifetimes and rotation. In Cloudflare create a custom API token, choose only the target account and operations below, restrict resources further where supported. Never use the Global API Key. Test each token against synthetic resources. Never paste tokens into source, chat, CLI flags, screenshots or logs.

| Operation | Permission for the selected resource |
|---|---|
| Direct Upload | Account → Cloudflare Pages → Edit, or account-owned Pages Write. Account-wide access requires isolating preview from production. |
| Existing Worker deploy or rollback | Workers Editor scoped to that Worker where available. Legacy Account → Workers Scripts → Edit is broader. Initial Worker creation needs Workers product Admin separately. No ongoing admin permission. |
| D1 status | Account → D1 → Read for inspection only |
| D1 provisioning, migration, import and export | Account → D1 → Edit / D1 Write. Separate backup token. A bound Worker deployment by itself does not require D1 management permission. |
| Change a Worker route or custom domain | Only when explicitly approved, add Zone → Workers Routes → Write for the affected zone. Keep out of normal release credentials. |

Set protected GitHub secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID per environment or operation. Use dedicated secret names for separate tokens and map the appropriate token into Wrangler's environment only for that step. Keep runtime session and agent secrets out of GitHub. Set non-secret variables CLOUDFLARE_PAGES_PROJECT_NAME, CLOUDFLARE_WORKER_NAME, PRODUCTION_API_URL, STAGING_API_URL when available, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_D1_DATABASE_NAME, PUBLIC_APP_ORIGIN and a default-off production switch. Use an independently verified public backup recipient key. Never store its private counterpart in Actions.

## Planned command surface

Root scripts are future contracts. Local development uses isolated .dev.vars, local DB and VITE_API_URL pointing to the local Worker. Commit sanitized examples only. Use frozen lockfile installs, pnpm dev for both servers, pnpm dev:web and pnpm dev:api for either. pnpm build creates the web dist and Worker dry-run bundle. pnpm lint, pnpm format:check, pnpm typecheck, pnpm test, pnpm test:integration and pnpm test:e2e support verification. pnpm db:generate proposes SQL, pnpm db:migrate:local applies to isolated local state. Remote scripts pnpm db:migrate:remote, pnpm deploy:api and pnpm deploy:web must reject use outside authorized Actions jobs.

Indicative Wrangler commands run from the respective app directories after validating pinned CLI help and config. Actual release commands must reuse the tested artifact and avoid a second differing build.

```sh
# apps/api
pnpm exec wrangler dev
pnpm exec wrangler deploy --dry-run --outdir dist
# Approved Actions job only, with the tested bundle as configured entry
pnpm exec wrangler deploy --env production --no-bundle
# apps/web
pnpm exec wrangler pages deploy dist --project-name "$CLOUDFLARE_PAGES_PROJECT_NAME" --branch main
```

## Release checklist and rollback

- [ ] First release explicitly authorized, tested commit matches main, no unresolved security or correctness failures, signed-off auth measurements and origin matrix.
- [ ] Confirm free usage, secrets, target resources, restore rehearsal, reviewed migrations, previous compatible release and rollback owner.
- [ ] Serialize migration, Worker, health, Pages, smoke and release summary. Verify running frontend and Worker versions, health, private route rejection and no financial mutations.
- [ ] On failure pause new releases. If Pages fails after Worker success, retain the compatible Worker while diagnosing. For a bad UI restore the prior verified production Pages deployment through a controlled recovery operation. Preview deployments are ineligible.
- [ ] For backend regression select a verified compatible Worker version via Wrangler rollback in an authorized recovery workflow. Check bindings, secrets and schema first. Verify health, authorization and UI compatibility again. If rollback is incompatible, deploy a forward correction via CI.
- [ ] D1 never rolls back implicitly. Follow [database recovery](BACKUP_RECOVERY.md) under separate authorization. Record the incident, release IDs and outcome.

References — [Pages Direct Upload](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/), [Pages CLI](https://developers.cloudflare.com/workers/wrangler/commands/pages/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [Worker commands](https://developers.cloudflare.com/workers/wrangler/commands/workers/), [roles](https://developers.cloudflare.com/workers/authorization/workers/), [token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/), [Pages rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/) and [Worker rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
