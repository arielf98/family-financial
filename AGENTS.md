# My Small Family · contributor guidance

Current approved scope is Phase 1, local testing only. Read [progress](docs/PROGRESS.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md) first. Do not create staging resources, deploy, publish or start Phase 2 without authorization. Preserve unrelated changes. No automatic upgrades, paid services or external publication.

- English source, identifiers, technical documentation, SQL and API contracts. Use translatable id-ID and English UI, IDR and Asia/Jakarta defaults.
- The pnpm workspace directories are apps/web, apps/api, packages/shared and packages/database. Use strict TypeScript, feature modules and a single Hono Worker. Keep shared code pure. Pages hosts the static Vite application, D1 is the only DB. No alternate infrastructure without approval.
- Use Wrangler for local D1, reviewed SQL migrations and GitHub Actions releases. Recheck official commands, dependencies, generated types, permissions and Free limits before implementation. Never test on production financial data.
- Apply [security policy](docs/SECURITY.md) server-side. Enforce scope and role per object. Use explicit origins, validated input, prepared SQL, bounded operations, durable idempotency, audit and revocation. Keep credentials and financial data out of Git, logs, screenshots and previews. No public registration.
- Read [financial rules](docs/FINANCIAL_RULES.md) before changing money logic. Whole IDR only, posted records only, distinct transfer wallets, net-zero family transfers, separate fees, linked refunds, opening excluded from income, protected closed months and no silent rule changes. Never assume an interactive D1 transaction.
- Use main with feature/* or fix/* and required CI. GitHub Actions is the sole release orchestrator. No competing deployments, unreviewed production migrations or automatic database restore.
- Run pnpm lint, pnpm format:check, pnpm typecheck, pnpm test, pnpm test:integration, pnpm build and relevant pnpm test:e2e. Use fresh isolated local D1 and synthetic fixtures. Stop local Vite before Playwright. Use pnpm db:migrate:local for the development database. Never print invitation codes in chat.
- Review mobile, desktop, accessibility, localization and failure states. Update docs/PROGRESS.md after each phase with actual evidence and known gaps. Do not label mockups or disconnected features as implemented.
