# Proposed D1 model

## Implemented subset

The [Drizzle schema](../packages/database/src/schema.ts) and [initial migration](../packages/database/migrations/0000_foundation.sql) contain ten tables. Phase 1 assigns each member one workspace and one or more passkeys. Separate identities are needed across workspaces at this stage. Caps are 30 active people, 50 wallet rows and 300 category rows per workspace including archived catalog entries. Merges archive leaf sources and link to an active sibling. Active children, incoming merge links and stale versions block unsafe operations. [Migration 0001](../packages/database/migrations/0001_ledger.sql) adds transactions, financial_periods, a workspace revision and a read-only movements view. Each nonzero Phase 1 opening becomes one unique system posting dated to wallet creation. The old column remains zero for compatibility with the original table constraints. New wallets and openings commit together. Only the view supplies balances.

Each transfer contributes one debit and one credit from one transaction. A nonzero fee has its own linked posting. Aggregate in SQLite integers and cast to TEXT before delivery to JavaScript. Each correction voids the former posting and its fee, then inserts a replacement with a unique predecessor. Reads use scoped predicates, compound references and integer amounts. History walks at most 100 versions. Closed rows in financial_periods guard writes.

[Migration 0002](../packages/database/migrations/0002_imports.sql) adds import_batches, import_rows, scoped reference and staging indexes and optional income recurrence. Staging never contributes to movements. A unique row position and line identify a normalized row. At confirmation, the selected staging row ID becomes the immutable original transaction ID. This association is retained across corrections so a modified batch cannot be reversed. Import metadata includes a manifest of ordered chunk digests. The upload endpoint reuses an unfinished match by uploader, wallet, filename, counts and manifest. Only the last 50 batches are listed. Staging data remains in local D1 until a retention policy is introduced.

[Migration 0003](../packages/database/migrations/0003_planning.sql) adds budget_months, budget_items, savings_goals, goal_entries, review_notes, reconciliations and close_snapshots. Month keys are local YYYY-MM. One optional transfer link per workspace and transaction is enforced by a unique index. Snapshot keys include the revision committed by the close. Reopening toggles the existing financial_periods row and retains every saved version. The application can discard unposted CSV previews explicitly.

[Migration 0004](../packages/database/migrations/0004_agents.sql) adds agent_keys, agent_requests and agent_drafts. The selector stays stable across rotations. Each agent request records its key generation, operation UUID, digest and receipt. Composite references keep each draft tied to a workspace and request. Original and edited inputs stay separate. A decision stores the reviewer and decision time. Only approved drafts can reference a transaction and that reference must match the draft ID. The ledger stores the source as agent, including separate transfer fees. Agent drafts never enter the movements view.

The rest of this document describes the target ledger model.

One production D1 database, SQLite dialect through Drizzle, with separate local and optional staging databases. The schema below is a design. Only local migrations have been applied.

## Relations

Use opaque IDs generated on the server. W denotes workspace_id. Every scoped parent has UNIQUE(W,id) and every scoped child references (W,parent_id), including optional links. Keep historical references with ON DELETE RESTRICT. Enforce foreign keys, enum checks, UTC timestamps, version numbers and bounded strings. Membership is retained with disabled_at after removal.

| Relation | Keys and invariants |
|---|---|
| users, sessions, passkeys, verifications | Follow the selected auth adapter's reviewed schema. One user per person. Unique credential ID, public key, counter, expiry and revocation as appropriate. Guard and purge expired challenges. No password provider by default. |
| workspaces, workspace_members | Currency IDR, timezone, ledger revision. PK(W,user_id), owner/member/viewer. Prevent removal of the last owner. |
| invitations | W, preassigned identity, role, unique token digest, expiry, issuer and used_at. One-use guard. |
| wallets | W, name, asset type, owner member, currency, display, included, archived_at. Unique active normalized name per W. |
| categories | W, kind, parent, display, archived_at, merged_into. Same-kind parent, two levels, no cycle. Separate uniqueness constraints for root and child names. |
| transactions | W, id, kind, positive amount_idr, wallet_id, to_wallet_id, category_id, classification, effective_date, status, source, creator, assigned_member, merchant, description, notes, reference, original_id, fee_for_id, import_batch_id, fingerprint, version. Distinguish actor from beneficiary. |
| tags, transaction_tags | Unique normalized tag per W and unique scoped transaction/tag pair. |
| budgets, budget_items | Unique (W,month), optional overall cap, unique (W,budget,category), nonnegative IDR. |
| savings_goals, savings_contributions | W, target, due date, monthly target, status, optional wallet. Dated signed allocations with optional unique transaction link. Derive progress. |
| financial_periods, monthly_reviews, reconciliations | Unique (W,month), open/closed, revision and closing actor. Versioned report snapshot and notes. Per-wallet observed and computed amount, difference, confirmer and timestamp. Missing period row must never bypass checks. |
| import_batches, import_rows, import_templates | Scoped upload metadata, uploader, sanitized display filename, expected count, mapping, status and counts. Unique (W,batch,row_number), normalized fields, digest, decision, warning and optional transaction link. Never persist file bytes. |
| api_credentials, idempotency_keys | W, agent, unique digest, scopes, issuer, expiry and revocation. Unique (W,principal,operation,key) with canonical request hash, resource IDs and response status. |
| audit_logs | Append-only application access. W, actor type/ID, action, resource type/ID, UTC, source, correlation ID and minimal structured before/after changes. No secrets, raw requests or unnecessary narrative. |
| rate_limits | Bounded, expiring attempt counters keyed by purpose and pseudonymous bucket. Avoid storing raw IPs. |

For a transfer, require a destination different from the source and no category. For other types forbid a destination. Require compatible categories on posted income and expense. Enforce one active opening per wallet, one fee per transfer and one posting per import row using scoped unique indexes. Model a two-wallet transfer as **one authoritative row**. Derive signed entries via a view or two indexed UNION ALL branches. This enforces equal legs without a second mutable ledger. Defer transaction_entries until actual split postings are required. No recurring, file or cached-balance tables initially.

## Atomicity and races

[D1 batch semantics](https://developers.cloudflare.com/d1/worker-api/d1-database/) commit ordered statements together or roll the batch back on failure. D1 does not expose interactive BEGIN/COMMIT through the binding. Avoid assuming an ORM transaction callback has those semantics. [Guard conditions in SQL](https://developers.cloudflare.com/d1/best-practices/query-d1/) and use [foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/).

1. Authenticate and validate. Resolve W from authorized membership or credential. Recheck authorization before returning any replay. Precompute IDs and canonical request digest.
2. In one D1 batch insert the unique operation key and enforce current active principal, object membership, permitted state, unchanged version, open months, active wallets, category policy and dependent limits. A zero-row UPDATE is a success in SQLite. Force a failed guard to abort, for example with a CHECK-constrained assertion on the operation row. Verify this on local D1 before adopting. Never treat unchecked preflight reads as a lock.
3. Apply all financial rows, fee, links, workspace revision and audit in the same batch. Assert expected effects before completion. A close uses the same revision guard, including for rows that would be inserted concurrently. Only return success after commit.
4. On a key collision load the matching committed result in scope. Same digest returns the original result, changed payload returns 409. On uncertain network failure reuse the original key. Keep durable write identities for financial records. Test two simultaneous writers, role removal, close races, stale edits and failure halfway through a batch.

## Query and import budgets

Index memberships (user_id,W), transaction lists (W,status,effective_date,id), (W,effective_date,id), source and destination (W,wallet_id,status,effective_date) and its destination counterpart, (W,category_id,status,effective_date), (W,import_batch_id,id), (W,fingerprint), audit (W,resource_type,resource_id,created_at) and period lookups. Inspect EXPLAIN QUERY PLAN on representative data. Add merchant, member or tag indexes only after measuring. Seek by date and ID, 25 rows default, 100 maximum. Range ≤366 days per analytic query. Use SQL aggregations, bounded search and per-wallet grouped sums, no per-row queries. For long histories evaluate reconciled monthly snapshots against full ledger recomputation before enabling them.

The current local cap is 2 MiB and 300 rows. Parse every file in a browser worker using Papa Parse. Support UTF-8 BOM, explicit alternate decoding, delimiters, date and number conventions, sign mapping or separate debit/credit. Reject ambiguous rows. Map category, merchant, reference, description, date, amount and wallet. Preview totals, exclusions, duplicates and invalid rows. Provide a template and saved bank mappings.

Stage normalized data only, 10 rows or 32 KiB per request, whichever is smaller. Use individual prepared statements with ≤100 bindings each, one bounded batch per chunk. Revalidate server-side, detect strict duplicate references where stable and flag fuzzy date/amount/wallet/description matches for review. Keep equal legitimate purchases possible. Track digest and progress by chunk. Stage partial uploads outside the ledger. Final confirmation checks expected count, digest, authorization and all dates again. Publish selected clean rows in one set-based atomic batch, exclude unapproved rows. Enforce a measured maximum finalization size before accepting uploads. Reduce the cap if the worst case exceeds CPU or write budgets. Never split a confirmed file into silently partial postings. Reverse only unchanged eligible rows from that batch atomically. Block the entire reversal on any closed period or edited dependency and list conflicts. Export via authorized bounded pages with spreadsheet formula protection.
