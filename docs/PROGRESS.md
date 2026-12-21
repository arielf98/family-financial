# Progress · 2026-12-21

## Phase 1 · local foundation implemented

The user approved Phase 1 and explicitly selected local testing only. No staging resources, production operations, payment changes or real family records were needed. This is a local acceptance milestone. Remote security, device and CPU gates remain open.

### Delivered

- pnpm monorepo, strict TypeScript, Hono Worker, generated environment types, local-only Wrangler D1 binding, ten-table Drizzle migration, React/Vite SPA with a lazy authenticated workspace, Tailwind styling, local UI components and a secret-free CI definition.
- Invite-only WebAuthn, terminal owner bootstrap, backup passkey enrollment, memory-only sessions, single or global logout, owner/member/viewer authorization and disabled-member rejection. Credential verification uses [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server). The Phase 0 password benchmark ruled out relying on scrypt for this experiment.
- English and Indonesian UI, system/light/dark, collapsible desktop sidebar, mobile bottom navigation, accessible native dialogs, balance masking, immutable whole-IDR opening balances, wallet creation/edit/archive, translated category hierarchy, guarded merge, invitations and access removal. Only implemented destinations are shown.
- Workspace-scoped references, authorization checked on D1 writes, optimistic versions, idempotent wallet creation, audit rollback and no direct database credentials in the SPA.

### Local acceptance evidence

| Check | Result |
|---|---|
| Toolchain | Frozen install, ESLint, Prettier, strict TypeScript and Vite build passed. Wrangler dry run packaged the Worker at 305.22 KiB gzip. No deployment. |
| Dependencies | Initial audit reported [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) in a legacy Drizzle Kit loader. Scoped override to esbuild 0.25.12, frozen reinstall and schema regeneration succeeded. Repeat pnpm audit returned no known advisories at check time. |
| Local migration | Replaced invalid generated expression index with separate root and child indexes. Fresh migration executed 26 statements, repeat showed nothing pending. D1 [quick_check and foreign_key_check](https://developers.cloudflare.com/d1/sql-api/sql-statements/) passed. Session lookup uses an index. Verified owner command in a separate disposable project copy. |
| 11 unit tests | IDR validation, exact sums and exclusions, Jakarta year rollover, normalization, unknown field and privileged invitation rejection. |
| 11 D1 integration tests | Real local Worker bundle and isolated Miniflare D1. Origin, size, content, auth, roles, expired credentials, throttling, foreign workspace references, duplicate and concurrent writes, stale edits, guard failures, category structure, forced audit failure rollback and integrity. |
| 3 Playwright scenarios | Virtual authenticators. Registration, replay rejection, logout, missing verification, expiry of a signed challenge, discoverable login, second authenticator recovery, storage inspection, single-use invite, all-session revocation, two isolated browser contexts, wallet editing, category merge and access loss. Wallet page width checked at 320/375/390/768/1024/1440/1920. A stale membership issue surfaced and was corrected by refreshing data on navigation. |
| Local timing | One 100-request session-read run measured 0.81 ms median and 1.66 ms p95 end-to-end on local Miniflare. Reproduce after pnpm build:api with pnpm exec vitest run tests/integration.test.ts --reporter=verbose --silent=false. These are wall times, not edge CPU or complete passkey timings. |
| Dev smoke | Local Chrome loaded the sign-in view, GET /health returned 200 and GET /api/v1/auth/session without a token returned 401 with no-store. |

### Open gates

- Separate authorization is needed for deployed synthetic staging. Measure real Worker CPU, D1 reads/writes and bundle behavior under [Free limits](https://developers.cloudflare.com/workers/platform/limits/). Test the final RP ID, current mobile browsers, Safari and Firefox with blocked third-party cookies, hardware passkeys, backup device and recovery. No formal security audit or real-device accessibility certification.
- CI is defined locally. No hosted workflow result is asserted. Release, migration and encrypted backup automation remain future work. No production approval.
- Phase 2 remains separate. Migrate the temporary wallet opening amounts into dated ledger records exactly once before transaction posting. No actual transaction ledger, CSV, analytics, agent or budget features are claimed in Phase 1. Keep using synthetic data.

## Phase 0 · historical planning record

- Inspected an empty local workspace and matching public GitHub candidate with no advertised HEAD. No existing dependency or convention to migrate. No Git initialization, remote changes or account configuration.
- Reconciled the product brief, Cloudflare Free constraints and GitHub Actions requirements. Created the [architecture and cost model](ARCHITECTURE.md), [schema](DATABASE.md), [rules](FINANCIAL_RULES.md), [API](API.md), [security review](SECURITY.md), [wireframes](WIREFRAMES.html), [design system](DESIGN_SYSTEM.md) and [roadmap](IMPLEMENTATION_PLAN.md).
- Defined the five workflow contracts, environment separation, approval gates, encrypted backup and rollback procedures. No YAML, Worker, migration or production credential has been provisioned.

## Evidence and gaps

| Review | Result |
|---|---|
| Platform and package checks | Read official references linked in each document and npm package metadata. No resolved project lockfile, bundle or deployed runtime yet. |
| Isolated Better Auth password microbenchmark | 20 samples per operation on local Node. CPU medians 54.14 ms hash and 54.09 ms verify. Proposed invitation-only passkeys pending measured Worker validation. |
| Static design document | Chromium via Playwright at 320, 375, 390, 768, 1024, 1440 and 1920 px. No page-level horizontal overflow. Desktop and phone studies use synthetic data. No live interactions or formal accessibility audit. |
| Document consistency | Verified 41 relative links across 15 Markdown files. Independently recalculated the transfer, refund and annual storage examples. These are arithmetic checks only. |
| Application checks | ESLint, strict TypeScript, Vitest, D1 migrations, Playwright user flows, CI, remote CPU, production smoke and restore testing await implementation. No claim of security readiness. |
