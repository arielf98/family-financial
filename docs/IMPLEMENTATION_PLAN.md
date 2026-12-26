# Implementation plan and decision record

**Phase 6 approved locally. Stop before cloud provisioning or publication.** The owner chose local simulation and deferred staging. It grants no authorization to publish code, create cloud resources, pay for services or deploy production. Work in small functional slices. Review evidence at each phase boundary before the next phase.

## Decisions requested

| Question | Proposed default | Consequence |
|---|---|---|
| Origin and access | Assume no owned domain. Test passkeys on the exact Pages host with memory-only sessions. Prefer same-site HttpOnly sessions if an existing domain is available. | Re-login on reload in no-domain mode. Decide before real enrollment. No password cost reduction. |
| Family policy | Invite only. Members review shared drafts and edit their own open entries. Owner controls all corrections, closing, exports and credentials. | Extra confirmation for high-impact operations. |
| Ledger | Whole IDR, single-row transfers, derived wallet balances and immutable correction links. | No split transfers or hidden balance cache. Use the [examples](FINANCIAL_RULES.md) as regression tests. |
| Import and agents | Explicit confirmation, bounded staging, unresolved rows outside balances. Agents create drafts only. | Lower risk of silent duplicate postings. |
| Cost and release | Free plans only. GitHub Actions controls deployments. Bootstrap and first production release are separate decisions. | No new domain, public signup, paid fallback or competing deploy triggers. |

## Incremental milestones

| Phase | Delivery sequence | Exit evidence |
|---|---|---|
| 0 · Design | Inspect local and remote candidate, compatibility, quotas, auth benchmark, screen studies, data/API rules, release and recovery plan. | Review [progress](PROGRESS.md), review risks and get approval to implement. |
| 1 · Foundation | **1A** Initialize pnpm workspaces with strict tooling, ignores, migration history and isolated D1. Add /health and secret-free CI. Prove passkey enrollment, session and revocation in the intended topology before business features. **1B** Build i18n, tokens, themes, accessible responsive navigation, owner bootstrap, invite and workspace policy. **1C** Deliver wallet and category creation, editing, archival, guarded merge and starter categories. | Frozen install, clean lint, format, typecheck and builds. Local D1 upgrades, foreign references, replay and permission tests. Playwright sign-in and navigation. CPU, origin, recovery and browser gates in [security](SECURITY.md). Stop and report if the authentication approach fails. |
| 2 · Ledger | Build shared validation and idempotent mutation service, opening, income, expense, transfer with fee, refund, edit, duplicate and void. Quick add, activity filters and search, audit history, summary and recent transactions. Add dashboard panels as their data becomes available. | Test real D1 commits and rollback, concurrent duplicate requests, wallet totals, transfer invariance, refunds, category grouping and Jakarta boundaries. Time mobile and desktop entry. Verify filters, stale edit recovery and privacy mode. |
| 3 · Imports and analytics | Ship CSV mapping, row repair, exclusion, preview, confirmation, recovery, history and reversal. Add export, category donut, date comparisons and drill-down by day, week, month, year, wallet, member, merchant and classification. | Test both sign conventions, malformed dates, locale separators, spreadsheet safety, retry after interruption, duplicate warnings, no partial finalization and invalid reversal. Check indexed plans and CPU on maximum accepted batch. Compare graph totals to the ledger. |
| 4 · Planning | Monthly budgets and copy, goals and allocation history, monthly insight reports, notes, wallet reconciliation, closing checklist and reopening. Complete dashboard and deterministic comparisons. | Test boundary percentages, zero income, nested allocations, goal transfers, late backdating, stale reviews, close/write contention and reclosure. Playwright budget and close flow. |
| 5 · Agents | Issue scoped credentials, expiry, rotation, revocation, single and batch drafts, authorized reads, review queue, bulk actions and OpenAPI documentation. Reuse the existing transaction and review service. | Test revoked/wrong scopes, concurrent replay, rate controls, explicit approval and three-item example. No agent path changes a posted balance directly. Verify contract and agent review end to end. |
| 6 · Release readiness | Finish remaining preview, production, migration and encrypted backup workflows. Run synthetic restore drill, dependency and security review, accessibility and performance checks. Add installable shell if private data stays excluded. Rehearse rollback. | CI gates simulated failure, correct SHA and race tests. Check all widths, reduced motion, keyboard, screen readers, passkeys, offline state, Free budgets and protected credentials. Require separate explicit first-production approval before any live deployment. |

## Common definition of done

Explain the slice, implement UI through persistence and backend policy, then run lint, formatting, strict types, unit, local integration, builds and relevant browser tests. Fix failures and rerun. Test initial, loading, empty, validation, duplicate, denied, quota and retry states where applicable. Inspect both languages and mobile/desktop. Keep a test for each financial invariant. Update affected docs and PROGRESS with results, assumptions, gaps and next gate. Do not expose unfinished controls or production sample data.

## Risks and stop conditions

| Risk | Prevention or response |
|---|---|
| Password verification or passkey flow exceeds 10 ms CPU | Reject password default, profile passkey and D1 route on real synthetic Worker. No weakening or automatic upgrade. |
| Cross-site cookie blocked or user loses device | Verify correct origin mode, secondary passkey and recovery rehearsal before family onboarding. |
| Duplicate charges, stale permissions or partial imports | Unique write identities, scoped SQL guards, atomic batches and race tests. Block release on any mismatch. |
| Financial exposure via public GitHub, preview, CI logs or backup | Verify intended repository, separate credentials, pin actions, no sensitive fixtures, encrypt and test restores. Skip preview if isolation unavailable. |
| Growth, abuse or quota exhaustion | Measure per query, bound work, enforce retries and pause bulk operations. Keep personal data recoverable offline. |
| Application rollback incompatible with D1 | Expand first, verify old client compatibility, pause and use explicit recovery procedure. |

Deferred scope is listed in [PRD](PRD.md). No paid infrastructure is required by the design. Live compatibility and cost remain subject to measurement and account quotas.
