# My Small Family

**Phase 1 · local foundation** for the family-financial project. The app currently supports invited passkey access, family membership, opening balances, wallets and a two-level category catalog. Use fictional data. Transactions, analytics, imports, agent access and remote deployments are outside this phase.

## Run locally

Use Node 24.13 or a newer patched 24.x and pnpm 11.25.0. No Cloudflare account or paid service is needed for this local setup.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate:local
pnpm owner:local
pnpm dev
```

1. In a private interactive terminal, run the owner command only for initial enrollment. It issues a single-use code valid for 15 minutes. Reissuing before enrollment invalidates the previous owner invitation. An existing owner blocks this operation. Do not send the code to chat or put it in an environment file.
2. Open [localhost:5173](http://localhost:5173) using the exact hostname. Select **Gunakan undangan**, enter the code and enroll with your device. A reload requires a new passkey login. Use **Keluarga → Tambah passkey** to register a separate backup authenticator while the login is fresh. Keep access to that device.
3. Use **Keluarga → Undang anggota** for a member or viewer. Hand over the invitation privately. Localhost invitations only work on the same host, e.g. a separate browser profile. The API listens at http://127.0.0.1:8787 and uses local D1 state under apps/api/.wrangler. Keep the dev server loopback-only.
4. For future runs use pnpm dev and **Masuk dengan passkey**. The local passkey will not work on a different production RP ID. No password reset or public sign-up flow exists. No real data until release gates pass.

## Verify locally

Stop the dev server before running Playwright so port 5173 is free. The test suite uses a separate temporary D1 database, virtual authenticators and synthetic records. Install Chromium once with pnpm exec playwright install chromium or point MSF_CHROMIUM to a compatible executable. Local macOS runs can use installed Chrome.

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm audit
```

pnpm build:api is a Wrangler dry run. pnpm build:web emits a local-only dist. The [checks workflow](.github/workflows/ci.yml) receives no deployment secrets. No deployment commands are enabled. Never use the current bindings or URLs for production.

## Design and operating procedures

1. [Product scope](docs/PRD.md) and [static desktop and mobile wireframes](docs/WIREFRAMES.html) · open the HTML locally.
2. [Architecture, compatibility and resource estimates](docs/ARCHITECTURE.md) and [security decisions](docs/SECURITY.md).
3. [Data model](docs/DATABASE.md), [financial rules and examples](docs/FINANCIAL_RULES.md) and [API boundaries](docs/API.md).
4. [Design system](docs/DESIGN_SYSTEM.md), [phase gates](docs/IMPLEMENTATION_PLAN.md) and [current evidence](docs/PROGRESS.md).
5. [Release setup](docs/DEPLOYMENT.md), [GitHub Actions](docs/CI_CD.md), [migrations](docs/DATABASE_MIGRATIONS.md) and [recovery](docs/BACKUP_RECOVERY.md).
