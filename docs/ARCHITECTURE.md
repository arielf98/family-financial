# Phase 0 · architecture and cost review

**Current scope** — The Phase 5 local implementation uses the no-domain passkey approach. See [progress](PROGRESS.md) and [lockfile](../pnpm-lock.yaml) for implemented evidence. The inspection and version table below are the original Phase 0 snapshot. The CLI compatibility date is 2026-12-16 to match the pinned local runtime. The activity table uses TanStack Table. Recharts 3.11.3 with react-is 19.3.1 and Papa Parse 5.7.2 load on demand. A same-origin module worker parses CSV files with no external services. The analytic endpoint aggregates in D1 and returns at most 366 time buckets and 300 groups. The dashboard requests analytics and a separate whole-month planning report for the month containing the range end. Planning uses 14 prepared reads in one D1 batch. Copying also reads the prior month. Preserve room within the [D1 query and statement limits](https://developers.cloudflare.com/d1/platform/limits/) for session checks, throttling, operation lookup, guarded writes and retries. Recheck aggregate read cost and [Worker CPU](https://developers.cloudflare.com/workers/platform/limits/) before enabling real traffic. Both API and browser tests run with local bindings only.

**Proposed, pending approval.** Inspected 2026-12-21. The local directory had no Git metadata, manifests, dependencies, application or conventions. The matching GitHub candidate `arielf98/family-financial` was public with no advertised HEAD. Local and remote names differ. Confirm the intended remote before linking or publishing anything. A private application must remain private even when source code is public.

## Deployment and trust boundaries

```text
Browser ── static assets ──> Cloudflare Pages (Vite dist, SPA fallback)
   │
   └── HTTPS /api/v1 ───┐
External agent ─────────┴─> one Hono Worker ── binding DB ──> D1
                              │
                    identity → policy → validation → shared transaction service
                              └── prepared SQL, atomic batch, audit

GitHub main → Actions CI → approval / serialized release → Wrangler
                                 D1 → Worker health → Pages → read-only smoke
PR → secret-free CI → eligible isolated Pages preview → synthetic data only
```

One modular monolith. Pages serves static assets only. No Pages Functions, SSR, always-on server, external database, R2, KV, Queues, Durable Objects, paid auth, hosted AI, paid monitoring or paid build runner. Production, optional shared staging and ephemeral local D1 never share bindings, credentials or exports. Staging is optional. No production fallback for missing config.

| Planned path | Responsibility |
|---|---|
| apps/web | React routes, translation catalogs, accessible UI, query cache, Web Worker CSV parser. Only public config such as VITE_API_URL. |
| apps/api | Hono composition root, strict environment schema, generated Worker types, auth, workspace policy, transactions, categories, wallets, analytics, budgets, goals, reviews, periods, imports, agents and audit modules. |
| packages/shared | Strict Zod contracts, error codes, enums and pure integer/date rules shared across runtimes. No database or Node imports. |
| packages/database | Drizzle SQLite schema, reviewed SQL migrations and D1 repositories. No browser entry point. |
| docs and .github | Decisions, OpenAPI, operations and five workflows. pnpm workspaces without a build orchestrator. |

The local [agent transport](../apps/api/src/agents/index.ts) accepts machine credentials on its own prefix. The route registry binds ten operations to nine scopes. Human sessions manage credentials and decisions on workspace routes. An agent can create review work only. Approval uses the ledger posting schema, combined wallet delta guard and transaction insert service. A ten-transfer batch with ten fees needs at most twenty ledger inserts plus the revision, audit and draft transition statements. No new binding, paid service, model call or polling loop is required.

A request gets a server-generated correlation ID, bounded body, origin and rate checks, authenticated principal, workspace role or agent scope, validated input and object-level checks. Services enforce financial invariants inside the write boundary. Central error translation hides SQL, secrets and stack traces. Read aggregates and paginated views on demand. Avoid storing authoritative balances in browser state or Worker memory.

## Compatibility review before installation

Registry snapshots are candidates, not a lockfile or a guarantee of runtime compatibility. Checked public npm metadata for engines and relevant peer ranges. Local Node 24.13.1 and pnpm 11.25.0 satisfy the selected tooling baseline. Recheck supported LTS, security advisories, peer resolution and generated types before pinning an exact patched toolchain.

| Target | Observations and verification gate |
|---|---|
| Browser and build only | React/DOM 19.3.1 satisfies React Router 8.5.5, Lucide React 1.94.0, Query 5.108.9, Table 9.3.3, RHF 7.94.0 and Recharts 3.11.3 peer ranges. Resolver 7.0.24 accepts RHF 7 and Zod 4. Vite 8.4.4 fits Tailwind Vite 4.3.5. Review locally generated [shadcn/ui](https://ui.shadcn.com/docs/installation/vite) components. [Papa Parse](https://www.papaparse.com/docs) 5.7.2 stays in the browser. Check production CSP with worker parsing, charts and lazy routes. |
| Edge | [Hono](https://hono.dev/docs/getting-started/cloudflare-workers) 5.0.4, [Drizzle](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1) 0.45.4 via drizzle-orm/d1, [Zod](https://zod.dev/) 4.6.7. Use Web APIs, no native SQLite modules. Prove with Wrangler types, dry-run bundle and local D1 integration. |
| Authentication | [Better Auth native D1](https://better-auth.com/blog/1-5) and [passkeys](https://better-auth.com/docs/plugins/passkey) 1.7.31 available. Drizzle peer range includes 0.45.4. Prefer native D1 for auth with one reviewed migration history. Test plugin dependencies, Web Crypto, challenge binding, cookies, bundle size and CPU. Enable nodejs_compat only for a demonstrated supported requirement. See [benchmark and alternatives](SECURITY.md). |
| Developer and CI only | Wrangler 4.176.0, Drizzle Kit 0.31.11, Vitest 5.1.2, Playwright 1.66.1, ESLint 10.17.0, Prettier 3.10.3. Vitest accepts Vite 8. TypeScript 7.1.2 appeared in registry, verify lint parser and ORM support before selecting a strict compiler version. No CLI or test dependency in the Worker bundle. |

## Verified Free boundaries

| Service | Documented constraint | Operating decision |
|---|---|---|
| [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 requests/day, 10 ms CPU per HTTP invocation, 128 MB per isolate, 50 subrequests per invocation | No large synchronous parsing, expensive password hashes or unbounded responses. Target p95 under 5 ms, p99 under 8 ms. Measure CPU separately from network wait. |
| [D1 usage](https://developers.cloudflare.com/d1/platform/pricing/) | 5 million rows read and 100,000 rows written daily, 5 GB total | Account-wide budgets include indexes, staging, migrations and background maintenance. Track rows scanned, not result count alone. |
| [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | 10 databases, 500 MB each, 7 days Time Travel, 50 queries/invocation, 100 bindings per statement, 100 KB SQL, 2 MB row/value, 30 s query limit | Each batch counts once toward invocation query count. Statement limits still apply individually. No separate fixed statement-count cap identified on that page. Use much smaller application limits. |
| [Pages](https://developers.cloudflare.com/pages/platform/limits/) | 500 builds/month, one concurrent build, 20,000 files on Free | Build in Actions, Direct Upload only. Budget fewer than 100 uploads/month conservatively. Do not assume that build and upload accounting are identical. |
| [GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | Standard hosted runners free for public repositories. GitHub Free private allowance 2,000 min/month and 500 MB artifact storage, shared by account. | Example 80 checks × 6 min + 20 releases × 5 min = 580 Linux min. Cap retention, check remaining allowance, keep paid usage disabled. |

## Capacity model · estimates, not measurements

Assume 4 people, 3 visits each per day, 10 API requests per visit, 20 extra writes and 20 agent or review calls. Assume one 300-row import monthly, no polling, existing Internet access and no new domain purchase. Target incremental infrastructure cost **USD 0/month** conditional on shared quotas.

- Ordinary day ≈ 160 requests. At 10 rows of access and lookup work per call, 12 aggregate loads × 2,000 scanned rows and 20 lists × 100 rows, allow 27,600 reads. 20 financial writes × 18 changed rows including indexes + 140 auxiliary writes ≈ 500 writes.
- Import day adds roughly 30 chunks × 2 calls plus setup, 300 × 40 additional reads and 300 × 25 writes including review. Allow 230 requests, 40,000 reads and 8,000 writes. Verify with D1 metadata, especially after adding indexes.
- 20 × 365 + 300 × 12 = 10,900 transactions/year. At an assumed 3–6 KiB each including audit, references and indexes, plus 5 MiB metadata, allow **37–69 MiB/year**. Measure real page growth quarterly. Revisit at 60% of the per-database ceiling or daily quotas, pause bulk activity at 80%. Never silently delete history or upgrade.
- Repeated long-range summaries, passkey verification, cold initialization, CSV validation, exports, adversarial traffic and lost indexes can dominate these estimates. Benchmark worst cases. No guaranteed availability under quota exhaustion. Show a recoverable error for 429/503, provider errors or non-JSON failures. Preserve unsent form state in memory, retry with the original key, and never show success before server confirmation.

See [data design](DATABASE.md), [phase plan](IMPLEMENTATION_PLAN.md) and [recovery](BACKUP_RECOVERY.md) for implementation gates.
