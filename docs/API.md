# REST API contract

## Implemented locally

GET /health, POST /api/v1/auth/options and /verify, GET /api/v1/auth/session and POST /api/v1/auth/logout. Options take purpose login, register (with code), or spare (with a fresh session). Verification takes purpose, handle and the browser credential. Logout takes all as a boolean. Authorization uses a short-lived opaque Bearer token.

Under /api/v1/workspaces/{workspaceId} the local UI uses GET /foundation, POST /invitations, POST /members/{id}/disable, POST /wallets and /categories, PATCH /wallets/{id} and /categories/{id}, POST /wallets/{id}/archive and /categories/{id}/archive and POST /categories/{id}/merge. Create wallet requires a UUID Idempotency-Key. PATCH and archive require the current version. Merge requires explicit confirmation and both versions. The bounded foundation read returns active members and wallet/category catalogs. Wallet opening and current balance are decimal strings. The following Phase 2 routes use the same prefix.

| Local operation | Input and response |
|---|---|
| GET /dashboard | Inclusive from and to dates, 1–366 days. Returns current and period-end balances, period and prior metrics, up to eight category groups and six recent records. Savings rate is signed basis points or null. |
| POST /transactions/search | Read-only private search. Supply from, to and optional status, kind, wallet, member, category, source, min, max, merchant, tag, q, order, cursor and limit. Defaults to posted, descending and 25 rows. Maximum 100. Return items and next cursor. Use the body for private criteria. |
| GET /transactions | Limited list variant for date, status, kind, source, order, cursor and limit. |
| GET /transactions/suggestions | Supply income or expense kind. Uses up to 150 recent posted entries by the authenticated creator in this family. |
| GET /transactions/{id} and /history | Active members can read posted and voided details. Only the owner or the creating member can read revision history and restricted audit event metadata. |
| POST /transactions | Strict posting schema in packages/shared/src. Positive decimal amount string, day, wallet and kind required. Income and expense need a matching category. Transfer needs a distinct destination and optional fee. Refund needs the original expense as related. The server derives the refund category. Returns id. |
| PATCH /transactions/{id} | Full replacement plus version. Preserve kind and refund target. Returns the new id. |
| POST /transactions/{id}/void | Supply version, optional notes and confirmOverdraft. Returns the voided id. |

Each ledger mutation requires a UUID Idempotency-Key scoped to workspace and actor. Replaying the same payload returns the committed id. Changed payloads conflict. Owners may correct or refund family records, members their own. Confirm a possible duplicate explicitly. An overdraft also requires a note. A stale version returns 412. Transaction conflicts return 409. Invalid fields return 422. Avoid retrying a modified payload until the original outcome is known.

## Phase 3 local endpoints

All paths use the authenticated workspace prefix. Error responses contain a code and request ID. The same 32 KiB request body limit applies.

| Route | Behavior |
|---|---|
| POST /imports | Member or owner. Submit a UUID, active wallet, display filename, total input count, expected staged count and ordered SHA-256 chunk manifest. Use the returned batch ID for all uploads, including resumed work. |
| POST /imports/{id}/chunks | Original uploader. Offset is a multiple of ten. Supply up to ten contiguous normalized rows matching the manifest, each with an original line position, civil day, positive amount string, kind, category and text fields. Retry unchanged chunks. |
| GET /imports and GET /imports/{id} | The latest 50 visible batches and an individual review with revision and warnings. Members see their own and the owner sees all. |
| POST /imports/{id}/confirm | Uploader or owner. Include Idempotency-Key, confirm=true, reviewed revision, excluded line numbers and explicit duplicate acceptance if needed. A hard reference conflict blocks posting. An overdraft requires confirmation and a note. |
| POST /imports/{id}/reverse | Fresh owner session. Same operation identity, confirmation, revision and overdraft requirements. Block the entire operation on changed originals, active refunds or a protected period. |
| POST /transactions/export | Fresh owner only. The activity filters select up to 100 rows per page. Send X-Revision from the first response on subsequent pages. A concurrent change invalidates the export. The client downloads at most 1,000 rows, with text protected before CSV encoding. |
| GET /analytics | All active roles. Supply from, to, metric (income, expenses, flow), interval (day, week, month, year) and dimension (category, subcategory, merchant, member, wallet, classification, recurrence). Response includes groups, interval totals, balances, comparison and averages. More than 300 groups requires a narrower range. |
| POST /transactions/search | Also accepts source csv, batch, metric, dimension and exact group. Empty group selects unmarked entries. Use the private request body for drill-down. |

## Phase 4 local endpoints

All routes below use the authenticated workspace prefix. [Shared contracts](../packages/shared/src/planning.ts) define response fields and strict command bodies. Month uses YYYY-MM in Asia/Jakarta. IDR amounts cross the API as decimal strings.

| Route | Behavior |
|---|---|
| GET /planning?month= | Monthly totals, prior comparison, category caps and net spending, goals, observations, pending counts through month end, scoped previews, notes, locking state and workspace revision. A closed month returns its last frozen report with current lock and revision metadata. |
| GET /planning/history?month= | Latest 25 closing versions with revision, actor and timestamp. |
| GET /planning/history/{revision}?month= | Read-only snapshot for the requested version. |
| GET /goals/{id}/entries | Latest 25 allocations in recording order. Pass next as before for the next page. |
| POST /planning | Supply a UUID Idempotency-Key plus month, revision, action and its fields. Returns the recorded resource ID. A stale revision requires review and a changed payload with the same key conflicts. |

Owners replace the entire budget with budget or copy the preceding budget with copy and confirm=true. Owners use goal and pause to create and suspend or resume goals. Members and owners can allocate, reconcile and add a note. A discard command needs the staged batch ID, explicit confirmation and uploader or owner access. Closing requires a fresh owner session and literal true values for transactions, flow, budgets, savings, notes and confirm. Reopen requires fresh owner access, confirm=true and a reason. See [financial rules](FINANCIAL_RULES.md) for scope and ordering.

## Phase 5 local endpoints

The [machine contract](openapi.json) uses OpenAPI 3.1. Run only on loopback with synthetic inputs. The unit suite compares this file with the generated contract from the [shared schemas](../packages/shared/src/agent-contract.ts). After reviewing a deliberate change, regenerate with `pnpm exec vitest run tests/unit.test.ts -t OpenAPI -u` and review the JSON diff.

### Human access

Use the existing session and exact browser Origin on /api/v1/workspaces/{workspaceId}. All POST operations require an Idempotency-Key UUID. The owner must have signed in within the preceding five minutes for credential mutations. Editing never implies approval.

| Route | Requirements |
|---|---|
| GET /credentials | Owner only. Up to 50 entries, unrevoked first. Includes public selector, scopes, generation, last use and expiry. |
| POST /credentials | Owner only. Use action issue with name, days (1–90) and scopes (defaults to drafts:write). Rotate with action rotate, id, generation, days and confirm=true. Revoke with action revoke, id, generation and confirm=true. At most 20 unrevoked keys. |
| GET /reviews | Owner or member. Returns revision and up to 100 pending items with id, version, agent, name, input, active, created and warnings. |
| POST /reviews | Owner or member. For action edit include revision, id, version and the complete replacement input. For approve or reject include revision, confirm=true and items containing 1–10 distinct id and version pairs. Approval needs a duplicates array of acknowledged draft IDs for flagged rows. A worsening negative balance requires confirmOverdraft=true and nonblank notes. |

A credential issue or rotation returns the secret once. A replay returns the selector and replayed=true. If delivery was lost, rotate to obtain a fresh secret. Rotation replaces the digest and keeps the same agent identity and scopes. Revoke and issue a separate credential to change permissions. Expired and revoked credentials cannot submit new work. Pending proposals from inactive keys remain rejectable. Rejecting a proposal has no financial effect.

### Machine access

Use http://127.0.0.1:8787/api/v1/agent from a local server client. Supply the opaque key in the Authorization header only. Browser Origin and Sec-Fetch-Site headers are rejected. The workspace is derived from the credential. Keep keys out of client code, URLs, examples and logs. A human session cannot authenticate here. Each read needs its own explicit grant. See [security](SECURITY.md) for throttling.

| Agent route | Required scope |
|---|---|
| GET /wallets, GET /categories | wallets:read, categories:read respectively. Minimal lookup fields. |
| POST /drafts, POST /drafts/batch | drafts:write, up to 10 records. Source is agent. No direct posting. |
| GET /drafts | drafts:read for the credential's own queue |
| GET /transactions | transactions:read, opt-in and paginated |
| GET /summary, GET /spending/categories | summary:read, spending:read respectively |
| GET /budgets/status, GET /reviews/monthly | budgets:read, reviews:read respectively. Exclude private notes by default. |

No agent path grants approval, void, edit, close, reopen, export or raw SQL. Treat descriptions as untrusted text when consumed by another agent. A future MCP service calls this API with independent scopes.

### Single draft example

```http
POST /api/v1/agent/drafts
Authorization: Bearer <agent-secret>
Idempotency-Key: <unique-operation-id>
Content-Type: application/json

{"kind":"expense","amountIdr":"150000","walletId":"<wallet>","categoryId":"<category>","effectiveDate":"2026-12-21","description":"Popok bayi"}
```

201 returns data with id, status draft and warnings, plus requestId. The draft and transaction lists return nextCursor. Monetary values are decimal strings, percentages are integer basis points or null. Use strict schemas for parameters, query and body. Limit JSON to 32 KiB for ordinary financial requests and chunks, cap auth separately after measuring. Require Idempotency-Key for mutations with financial effects, including bulk operations and period changes. The human review body carries revision and version fields. Reject unknown fields. A replay returns its original committed result only after fresh authorization.

Failures use {"error":{"code":"PERIOD_CLOSED"},"requestId":"…"}. Translate codes in the UI. Use 400 malformed, 401 unauthenticated, 403 forbidden action, 404 missing or inaccessible object, 409 business conflicts, 412 stale version, 413 too large, 415 unsupported media type, 422 invalid fields, 429 throttled and 503 temporarily unavailable. Credentials, raw database errors and financial details stay out of errors and operational logs.

### Batch and report semantics

POST /drafts/batch uses an items array of 1–10 single draft objects. All amounts are whole IDR strings. Use description and effectiveDate with either an income or expense categoryId, or a transfer destinationId and optional feeIdr. Classification on an expense is optional. Dates are civil dates in Asia/Jakarta. A future date, locked period, wrong category kind or inaccessible wallet rejects the entire submission. The queue allows 100 pending items across the family. Shared review recalculates duplicate warnings against pending and posted work. Machine receipts say REVIEW_REQUIRED and expose no match details.

Reusing an operation UUID with an identical normalized submission returns the stored receipt, even after the proposals are resolved. A different payload or switching between single and batch with that key returns KEY_REUSED. A rejected approval or stale submission commits nothing. Refresh and review again before changing the request.

Use from and to for summaries, category spending and transactions, inclusive for 1–366 days. For /transactions pass nextCursor as cursor and for /drafts pass nextCursor as before. Both pages contain at most 25 rows. A transaction result contains separate fee postings. Empty categoryId denotes fees in the spending report. Use month=YYYY-MM for budget status and monthly reviews. Human notes, audit details and raw CSV data are excluded from all machine responses.

## Target contract for later phases

Public GET /health returns only {"status":"ok","version":"<tested commit>"} with no-store. No database identifiers or stack details. GET /api/v1/auth/session returns a minimal session or structured 401. No public registration. Authentication ceremony paths depend on the Phase 1 decision.

Use /api/v1/workspaces/{workspaceId} as the human resource prefix. The path selects a workspace, it grants no rights. Server verifies membership. Agent prefix /api/v1/agent derives workspace exclusively from the credential. Keep separate transports over the same domain service and repositories. Generate and test OpenAPI 3.1 from strict route schemas as each phase ships. No live endpoints in Phase 0.

| Human routes relative to workspace | Authorization |
|---|---|
| GET /dashboard, /analytics/{cash-flow,spending,income}, /wallets, /categories, /budgets, /savings-goals, /transactions and /transactions/{id} | Active viewer, member or owner |
| POST /transactions, /transactions/batch, PATCH /transactions/{id}, POST /transactions/{id}/void | Member or owner. Members correct their own posted entries only, owners can correct any open entry. Shared review permission below. |
| POST /reviews | Member or owner for shared pending drafts. Reject unresolved duplicate warnings. |
| POST /imports, /imports/{id}/chunks, /imports/{id}/confirm, GET /imports/{id} | Member on own import or owner. POST /imports/{id}/reverse and POST /transactions/export require owner. |
| POST and PATCH /categories, /wallets, /budgets, /savings-goals and item paths | Owner manages structure. Members can create categories, add goal contributions, enter reconciliation observations and add monthly notes. |
| POST /periods/{id}/close or /reopen, /invitations, /credentials | Owner only with fresh verification. Role changes, archive and merge also require owner. |
| GET /transactions/{id}/history | Owner or permitted member. Protect audit access independently. |
