# Database change procedure · proposed

One history under packages/database/migrations. Drizzle schema is the source for design and generated diffs. Wrangler owns application and migration tracking. No schema push against production, dual migration runner, automatic reset or wholesale replacement. Never edit a previously applied migration. Include auth tables in the same reviewed history.

## Local upgrade 0001

Stop local writers. Apply with pnpm db:migrate:local. Check pending migrations again, database integrity, references, the zero legacy column and opening totals against the previous state. The synthetic upgrade test in tests/ledger.test.ts inserts two independent households before applying 0001. The Phase 1 binary reads the retired field, so reverting the binary alone would show wrong balances. Do not roll it back onto this database. A remote upgrade needs a separately rehearsed compatibility and recovery plan.

## Local upgrade 0002

Run pnpm db:migrate:local with writers stopped. The migration adds import staging and indexes and a nullable income recurrence column. Existing amounts and the movements view are untouched. Verify integrity and scoped foreign keys, a second no-op run, signed totals and the reference lookup query plan. Never replay a posted file to recover a response. Check status and operation identity first.

## Local upgrade 0003

Stop writers and run pnpm db:migrate:local twice. Verify quick_check and foreign_key_check. The seven planning tables and indexes are additive and do not change ledger movements. No backfill creates fictitious reports for manually seeded closed periods. A missing snapshot fails closed. Older binaries cannot enforce goal links and pending review rules. Keep writers stopped if a downgrade is required and investigate with synthetic data before opening access.

## Local upgrade 0004

Stop development writers. Apply pnpm db:migrate:local and repeat for a no-op. Check foreign keys, integrity and the draft_pending lookup. All new tables and indexes are additive. The upgrade creates no credentials or postings. Older application code cannot account for pending agent drafts before closing a period. Prevent outdated writers from serving the upgraded database. Preserve request receipts and audit records on recovery and revoke restored agent access before reconnecting clients.

## Prepare

1. Generate a numbered SQL proposal with pnpm db:generate. Review SQL, foreign keys, uniqueness, triggers, index costs and null/default behavior. Confirm Wrangler discovers exactly those SQL files in order. Version migration metadata with the schema.
2. Run against fresh local D1 and a synthetic prior-version fixture. Verify no pending files on a second pass, old and new code compatibility, foreign_key_check, quick_check, query plans, row counts, signed sums, authorization and audit continuity. Never copy production financial data into CI.
3. For breaking changes first add nullable structures, tolerate both representations, backfill in bounded resumable chunks, compare under load, switch reads and stop old writes. Only remove old structures in a separately approved future change after the rollback window.

## Inspect and apply

Indicative commands from apps/api after Phase 1 config, using DB and a dedicated production environment. Confirm with pinned Wrangler help. Local tests must never pass remote credentials.

```sh
pnpm exec wrangler d1 migrations list DB --local
pnpm exec wrangler d1 migrations apply DB --local
# Only inside the authorized remote workflow
pnpm exec wrangler d1 migrations list DB --env production --remote
pnpm exec wrangler d1 migrations apply DB --env production --remote
pnpm exec wrangler d1 migrations list DB --env production --remote
```

Serialize production changes, backups and releases with the same non-canceling lock. Inspect target account, database UUID, current schema and expected sequence. Log actor, SHA, approved migration names and digests, backup reference, UTC timing and outcome only. Wrangler apply may execute **all** pending migrations. Require exact equality of the entire pending list and approved immutable content. Block unknown state, drift or an extra file. Do not rely on a substring scan to authorize SQL.

Ordinary deploys may apply only preapproved additive changes tied to that SHA. High-risk data updates, column removals, table rewrites and constraint changes require manual main dispatch with named reviewer, verified backup and explicit operational plan. Never automate dropping, resetting or truncating production financial data. When environment reviewers are unavailable, require authorized manual dispatch. Abort if permissions cannot be isolated.

On failure halt the release. Check the migration history and actual schema before retrying. Earlier files may already be committed. Preserve evidence, verify integrity, repair with a new reviewed migration and test against a disposable copy. Recover from a verified backup only after an explicit owner decision. See [recovery](BACKUP_RECOVERY.md), [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) and [Wrangler D1 reference](https://developers.cloudflare.com/d1/cli-commands/).
