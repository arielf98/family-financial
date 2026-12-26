# Progress · 2026-12-26

## GitHub-only deployment configuration · 2026-12-26

- Explicitly set and read back PRODUCTION_ENABLED, AUTO_RELEASE and PREVIEW_ENABLED as false. No migration, remote backup, staging, production release or plan change was requested.
- The connected Worker build previously used the local configuration and a separate root deploy command. Added guards for Workers Builds, Pages Git builds, direct use of local Worker configuration and release attempts outside this repository's GitHub-hosted runners. Native build simulations and a raw Wrangler dry run stopped before bundling. The workspace dry run and type generation remain available.
- The CLI session returned 403 for the Worker build trigger list. Verify disconnection under Settings → Builds as described in the [runbook](DEPLOYMENT.md#one-release-path) before allowing production. No Pages Git integration for this project was found.

## Hosted CI · 2026-12-26

The owner cancelled staging and requested the GitHub pipeline. The [feature pull request](https://github.com/arielf98/family-financial/pull/3) runs the credential-free checks on GitHub-hosted Linux. [Run 51947208088](https://github.com/arielf98/family-financial/actions/runs/51947208088/job/160610751127) succeeded for PR head 10d005f. The registry audit reported no known vulnerabilities at that time. The logs confirm 22 unit tests, 55 isolated D1 integration tests, 5 release-control tests and 9 browser tests passed. Synthetic encrypted recovery took 7.799 seconds. Preview, production and artifact upload were skipped.

This verifies CI only. No staging, production deployment, real database migration or production backup was run. Leave all release switches off. A Git provider connection alone does not configure Actions deployment credentials. Verify native build triggers independently before enabling deployment. The production backup workflow requires a private repository, so encrypted artifact publication is blocked on this public repository.

## Phase 6 · local security, recovery and release rehearsal

The owner approved local work only. No cloud resources, account settings, hosted Actions runs, deployment, paid service, actual backup key or personal financial records were used. The first hosted test and first release still need separate authorization.

### Results

- [Security review](SECURITY_AUDIT.md) covers authentication, sessions, scopes, browser storage, financial integrity, backup and release controls. Added commit-time freshness checks, a live export authority check, host restrictions and local sign-out on network failure. Prior agent approval requirements remain in force.
- Frozen offline install, ESLint, formatting, generated Worker types, TypeScript, local D1 migration check and both builds passed. No pending development migrations. 22 unit, 55 isolated integration, 9 Chromium and 5 operations tests passed, 91 in total. The separate encrypted recovery drill also passed. The expected 503 in the release rehearsal is from an intentionally wrong Worker hostname.
- [Recovery](BACKUP_RECOVERY.md) took 6.605 seconds for a small synthetic fixture on the final run, including key creation, fresh migrations, export, encryption, corruption checks, restore and verification. Recovered balances were Rp617,500 and Rp500,000, total Rp1,117,500. Net expense was Rp82,500 and income zero. Every retained field matched after deliberate access invalidation and revision advance. A test spanning 84 categories verified later merge destinations and multiple batches. This timing is not a production recovery estimate.
- Added PWA manifest, two icons and offline notice, with immutable caching for hashed assets. Virtual passkeys, keyboard language switch, reduced motion and mobile through desktop layouts passed. Local repeated expense medians including refresh were 268 ms at 1440 px and 265 ms at 375 px. Local initial JavaScript and CSS were 85,718 and 5,771 bytes gzip respectively. Wrangler reported a 329.01 KiB compressed Worker. These are local measurements only.
- [Five workflows and two composite actions](CI_CD.md) passed YAML and shell checks. Checked 437 dependency integrity records and selected credential patterns. Isolated release tests checked artifact identity, migration approvals, wrong host, partial version mismatch, simulated application rollback and auth smoke. Rehearsal used separate stamps on the same code, no production rollback or D1 rewind.
- Development servers resumed. Direct local UI and health returned 200. Private session and agent wallet endpoints returned 401 unauthenticated. Browser-origin agent access returned 403. All observed API responses used no-store.

### Remaining gates

Production and preview are disabled by default. Registry advisory checks, GitHub runner behavior, environment protections, actual permissions, edge CPU and quotas, physical passkeys, assistive technology and owner recovery cutover remain unverified. The [deployment checklist](DEPLOYMENT.md) and [security review](SECURITY_AUDIT.md) are release gates. Use synthetic fixtures until explicitly authorized.

## Phase 5 · local agent API and human approval

The owner authorized Phase 5 with mandatory human approval and local testing only. No staging resources, hosted tests, deployment, publication, real agent, paid API or production records were used. Phase 6 was outside this earlier milestone.

### Delivered

- [Machine API](../apps/api/src/agents/index.ts) with ten operations and nine explicit permissions. The default key can submit drafts. Wallet and category lookup, own submission status, posted transactions, summaries, spending, budgets and monthly reviews are separate grants. The [contract](openapi.json) is checked against shared Zod schemas and the route registry. See [API notes](API.md#phase-5-local-endpoints).
- [Credential management](../apps/api/src/agents/credentials.ts) requires a fresh owner session for issuance, rotation and revocation. The Worker stores the secret digest, generation and last-use time. Browser sessions and agent keys have separate transports. Submission identity survives rotation. The owner receives the secret once.
- [Drafts and decisions](../apps/api/src/agents/drafts.ts) preserve original proposals, edits, scope, agent, reviewer and operation receipts. Drafts remain outside movements. Approving a selection uses ledger validation, aggregate wallet checks, separate fee inserts and one revision-guarded D1 batch. Rejection and editing never post money. Pending drafts block closing through their effective dates.
- [Agent screen](../apps/web/src/agents/Agents.tsx) in Indonesian and English includes key management, review, correction, duplicate acknowledgments, approval and rejection. Statements identify agent postings. The monthly review links to pending work.

### Local evidence

- Frozen offline installation, lint, formatting, Worker type generation, TypeScript, Vite and Wrangler dry run passed. Compressed Worker size was 328.67 KiB. All 82 automated checks passed across 22 unit tests, 52 isolated D1 integrations and 8 Playwright scenarios.
- [Migration 0004](../packages/database/migrations/0004_agents.sql) applied locally in eight commands. A second pass found no pending migrations. quick_check returned ok, foreign_key_check was empty and the cutoff lookup used draft_pending. The dev page /agents returned 200. Unauthenticated wallet, credential and review requests returned 401. A browser Origin on the machine API returned 403. All observed API responses used no-store.
- Tests exercised credential expiry, generation changes, scope denial, unauthorized workspaces, malformed payloads, session separation, fresh owner checks, rate limiting, duplicate warnings, stale edits, overdraft checks, date locks, maximum batch and queue sizes. Injected authorization loss and a second-post failure rolled back the writes. Identical concurrent submissions and approvals created one result. Competing approval and rejection allowed one terminal decision.
- In the local browser, a virtual passkey owner created a restricted synthetic key. An isolated client submitted three expenses of Rp150,000, Rp75,000 and Rp350,000 for children, food and electricity. The test edited one description, verified that an unchecked approval posted zero rows, explicitly approved all three, and checked a wallet fell from Rp1,000,000 to Rp425,000. Rejecting a subsequent duplicate left three agent postings. Revocation blocked the client. Masking, accessible labels, language switching and widths of 320, 375, 390 and 1440 CSS pixels were exercised.

### Boundaries

- A family can retain 20 unrevoked keys and 100 pending proposals. Each submission or decision covers at most ten entries. Agent-created expenses, income and transfers are supported. Refunds retain their existing human workflow. The app receives structured JSON and uses no hosted language model. Reviews are refreshed on demand.
- Only local simulation was authorized. Edge CPU, aggregate Free plan usage, actual network identity, physical passkeys, real screen readers, external clients and hosted CI remain unverified. Keep using synthetic fixtures. No secret is included in the repository or this report.

## Phase 4 · local planning and month end

The continuation request after Phase 3 was interpreted as proceeding with the next local milestone. No cloud provisioning, publication, staging, deployment or paid service. No Phase 5 work.

### Delivered

- [Planning](../apps/web/src/planning/Planning.tsx) has a month selector, bilingual budget, savings and review pages, historical reports and balance masking. The dashboard adds a selected-period cash flow chart, spending shares when representable as a donut, a monthly budget panel and category alerts. The budget always covers the calendar month containing the end date.
- [Planning API](../apps/api/src/planning/index.ts) and [monthly report](../apps/api/src/planning/report.ts) share [typed validation and integer calculations](../packages/shared/src/planning.ts). Owners set monthly, parent and child limits, copy prior limits, and create and pause goals. Members and owners can add notes, record observations, allocate funds and release earmarks. A linked transfer can be used once, with matching date, destination and amount. Its creator or an owner can link it.
- Ended months require a full checklist, a family note, reconciled wallets and no pending items through the cutoff. The owner must have signed in within the last five minutes to close or reopen. Reopening requires a reason and preserves the prior snapshot. The server enforces order, revision, scope, session and idempotency in the write path. See [API](API.md), [rules](FINANCIAL_RULES.md), [migration](DATABASE_MIGRATIONS.md) and [security](SECURITY.md).

### Verification with synthetic data

- Offline frozen installation, lint, formatting, generated Worker types, strict TypeScript, Vite build and Wrangler dry run passed. Compressed Worker size was 322.65 KiB. All 70 tests passed across 21 unit tests, 42 D1 integrations and 7 Playwright scenarios.
- Applied [0003](../packages/database/migrations/0003_planning.sql) locally in 16 commands. The repeat found no pending migrations. quick_check returned ok, foreign_key_check returned no rows and the goal history range lookup used goal_days. Local /planning and /health returned 200. The API returned 401 without a session and 403 for an untrusted Origin. API responses used no-store.
- The ledger fixture produced Rp80,000 of category spending after refund, Rp82,500 including fees and Rp150,000 in unique allocations including a Rp100,000 child. A Rp300,000 transfer followed by a Rp10,000 release left Rp290,000 allocated with no consumption or income. Tests exercised zero-income ratios, exact thresholds, duplicate linking, backdated releases, role and workspace boundaries, private preview metadata, stale revision, concurrent close and posting, expired freshness and reclosure order. Simulated snapshot failure and session deletion during commit rolled back the revision, lock and audit.
- Playwright used a virtual authenticator and synthetic amounts. It verified a Rp25,000 allocation reached 5% of Rp500,000, retained a wallet balance of Rp150,000, blocked closing with a Rp1 mismatch, then reconciled, closed, reopened and read the frozen report. It checked labels, masking, Indonesian and English, and horizontal layout at 320, 375, 390 and 1440 CSS pixels across planning views. The first test runs exposed a stale cached form and a navigation timing issue. Forms now wait for the initial refresh and the test waits for the selected month.

### Limits and next gate

- The workspace has a 50-goal cap, up to 100 notes per month and 300 category entries. Goal history pages contain 25 records. The UI lists the latest 25 closing snapshots and at most 50 accessible staging previews per review. Manual allocations are virtual, not a reservation at a bank. Releasing an allocation does not unlock its linked transfer. A correction path for a wrongly linked transfer remains a future decision.
- Edge CPU, shared Free quotas, physical passkeys, screen-reader behavior on devices and hosted CI remain unverified. Use fictional data only. Separate authorization is required before Phase 5, staging or any publication.

## 2026-12-23 · Phase 3 local CSV and analytics

The user requested continuation after Phase 2. Work remains local and uses synthetic fixtures. No hosted workflow, release, production data, paid feature or externally provisioned resource was used for testing.

### Delivered

- [Import wizard](../apps/web/src/imports/Imports.tsx) with picker and drag-and-drop, browser worker, UTF-8, Windows-1252 and UTF-16LE decoding, delimiter selection, date and IDR grouping conventions, signed or split columns, configurable direction, three local column templates, sample download, repairs, exclusions and explicit review. Files with a recognized non-IDR currency column are rejected. Otherwise IDR is assumed. Internal transfers and refunds must be excluded and recorded separately.
- [Import service](../apps/api/src/imports.ts) with staged normalized rows and verified chunk manifests, safe retries, duplicate/reference checks, revision and session guards, audit and all-or-nothing publishing. A completed preview can be reopened. Reselect matching inputs for an interrupted upload. An original that was edited, voided, refunded or protected by a closed period prevents reversal of the entire batch. Fresh owner access is required for reversal and export.
- Filtered CSV downloads with quoted fields and protection against formula prefixes. [Analytics](../apps/api/src/analytics.ts) uses aggregate D1 queries, daily through annual intervals, cash flow, historical balances, savings rate, spending averages, changes and grouping. Category, subcategory, wallet, member, merchant, needs/wants/goals and manually marked income frequency link to filtered activity. Positive groups use a donut chart. Negative groups use signed figures. Masking removes chart data from the rendered UI.
- [Migration 0002](../packages/database/migrations/0002_imports.sql), [API](API.md), [rules](FINANCIAL_RULES.md), [security](SECURITY.md), [setup](../README.md) and [migration notes](DATABASE_MIGRATIONS.md) updated.

### Local verification

- Frozen offline installation, lint, formatting, generated types, strict TypeScript, Vite build and Wrangler dry run passed. The compressed Worker was 316.67 KiB. All 58 automated checks passed, comprising 19 unit tests, 33 local D1 integrations and 6 Playwright scenarios.
- Migration 0002 applied in 11 local commands. No pending migrations on repeat, quick_check returned ok and foreign_key_check returned no rows. EXPLAIN QUERY PLAN confirmed the tx_reference index. A synthetic 300-row import was staged in 30 chunks and reversed to the original wallet balance. An injected second-row failure rolled back all changes and allowed retry. Tests also cover confirmation races, cross-workspace and revoked access, stale revision, overspending, strict reference conflicts and protected periods.
- The browser scenario used four fictional rows. One invalid row was excluded and a repeated reference was blocked. Two records moved a wallet from Rp150,000 to Rp200,000. The spending group and filtered export matched Rp25,000. Full reversal restored Rp150,000. The test verified masking, formula text neutralization, review recovery, chart rendering and layout at mobile and desktop widths.
- Local V8 sampling of three 300-row confirmations on isolated Miniflare with pre-staged synthetic rows showed 25, 3 and 2 samples in the bundled Worker code. Wall times were 29.9, 40.5 and 54.5 ms, including local D1. The sampling interval was requested at 100 microseconds. Sampling is too sparse to certify a CPU limit. These are local observations only.

### Limits and next gate

- Limits are 2 MiB, 300 records, ten rows per request, 32 KiB request bodies, 50 recent import batches, 1,000 exported records and analytic ranges of 1–366 days. More than 300 groups requires a narrower range. Templates store positions and conventions in the current browser. Staged normalized records remain in local D1. No raw file is retained by the API.
- Real edge CPU, shared quotas, physical passkeys, accessibility on real devices and spreadsheet behavior after re-saving require further validation. The local build is not approved for real family records. No staging or production action is authorized. Phase 4 planning features remain pending separate approval.

## 2026-12-21 · Phase 2 local ledger


The user authorized local work only. The local Worker and isolated D1 tests use synthetic records. No staging, production, paid services or hosted deployment were required. Continue to use fictional data.

### Implemented

- [Ledger migration](../packages/database/migrations/0001_ledger.sql) preserves nonzero opening amounts exactly once. Current and historical balances come from the posted movements view. The database enforces integer whole IDR, scoped references, unique openings, fee links and correction predecessors.
- [Posting service](../apps/api/src/ledger.ts) handles income, expenses, transfers, fees, partial refunds, corrections, voiding and duplicate warnings. The operation ID survives retries. A session, role, open-period and revision check protects the atomic batch. Earlier versions remain visible. Owners can correct any open record and members their own. Viewers have read-only access and cannot inspect audit events.
- [Dashboard and activity](../apps/web/src/ledger/) show balances, net expenses, flow, savings rate, comparisons, recent records, category groups and search. Full family and selected-wallet totals use separate labels. Filters and most recent wallet stay in memory. Private search terms travel in the request body. Quick entry supports category shortcuts, inline creation, notes, optional details and save-and-continue.
- [Rules](FINANCIAL_RULES.md), [local routes](API.md), [migration cautions](DATABASE_MIGRATIONS.md) and [security boundaries](SECURITY.md) reflect the current behavior.

### Local acceptance evidence

- All 44 local tests passed after the final changes. The suite includes 14 unit tests, 25 isolated D1 integration tests and 5 Playwright scenarios. Frozen offline installation, lint, format check, generated Worker types, strict type checking, Vite build and Wrangler dry run passed. The Worker package was 312.06 KiB gzipped.
- For five automated expense entries per viewport, median click-to-refreshed-balance times were 118 ms at 1440 px and 124 ms at 375 px. These measure local automation only. The dev frontend and health endpoint both returned 200. A session request without credentials returned 401 with no-store.
- Registration advances the workspace revision in the same batch as membership and initial category creation. An additional refund correction test verifies the original period stays unchanged when a later period receives a refund, even if its net expenses become negative.
- Wrangler applied 0001 to the existing local database in 18 commands. The second run had no changes. quick_check returned ok, foreign_key_check returned no violations and the legacy opening column had no nonzero rows. The test harness also upgrades populated synthetic Phase 1 databases.
- [Reconciliation tests](../tests/ledger.test.ts) start with two wallets at Rp1,000,000 and Rp200,000. A Rp300,000 internal transfer preserves Rp1,200,000 and does not enter income or expenses. A Rp2,500 fee, Rp100,000 expense and Rp20,000 refund leave Rp617,500 and Rp500,000, combined Rp1,117,500. Net spending is Rp82,500. Eight rounds of independently accumulated mixed postings also reconcile. A separate 9,010-row test exceeds JavaScript's safe integer range without losing a rupiah.
- Tests exercise duplicate and concurrent requests, changed replay payloads, conflicting edits, aggregate refund limits, immutable linked fees, prior-period protection, member isolation and stale permissions. Injecting a failure at fee insertion rolls back both wallets, the audit operation and revision. A retry using the same key commits once.
- [Browser tests](../tests/passkeys.spec.ts) use virtual authenticators, including lost-response retry, duplicate warning, stale form recovery, masking, category filtering, invalid decimals, transfer, refund, editing, voiding and overdraft confirmation. Screens were checked in Indonesian and English at mobile and desktop widths. Automated entry timings measure browser steps through balance refresh with synthetic records.

### Limits and next gate

- Local tests do not establish edge CPU, remote D1 quotas, physical passkey compatibility or production security. Real-device and human entry timing remain unverified. Do not introduce cloud resources without separate authorization.
- The warning for negative balances checks the resulting current balance. Historical reports use effective dates. An earlier shortfall later covered by income does not independently trigger a warning. Free text stays visible when structured amounts are masked. The dashboard shows up to eight category groups. Aggregate totals always use all eligible rows. The revision history query is bounded to 100 versions.
- The migrated local schema requires the Phase 2 API. Do not roll back to the Phase 1 binary on this database. The monthly close workflow, imports, exports, extended analytics, budgets, goals, agent access, hosted checks and deployment remain outside this acceptance. Await Phase 3 authorization.

## Phase 1 · historical local foundation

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
- Phase 1 stopped at dated wallet openings. The Phase 2 entry above records the subsequent ledger migration.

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
