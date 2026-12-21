# REST contract proposal

## Implemented locally

GET /health, POST /api/v1/auth/options and /verify, GET /api/v1/auth/session and POST /api/v1/auth/logout. Options take purpose login, register (with code), or spare (with a fresh session). Verification takes purpose, handle and the browser credential. Logout takes all as a boolean. Authorization uses a short-lived opaque Bearer token.

Under /api/v1/workspaces/{workspaceId} the local UI uses GET /foundation, POST /invitations, POST /members/{id}/disable, POST /wallets and /categories, PATCH /wallets/{id} and /categories/{id}, POST /wallets/{id}/archive and /categories/{id}/archive and POST /categories/{id}/merge. Create wallet requires a UUID Idempotency-Key. PATCH and archive require the current version. Merge requires explicit confirmation and both versions. The bounded foundation read returns active members and wallet/category catalogs. The ledger and agent routes below remain proposals.

Public GET /health returns only {"status":"ok","version":"<tested commit>"} with no-store. No database identifiers or stack details. GET /api/v1/auth/session returns a minimal session or structured 401. No public registration. Authentication ceremony paths depend on the Phase 1 decision.

Use /api/v1/workspaces/{workspaceId} as the human resource prefix. The path selects a workspace, it grants no rights. Server verifies membership. Agent prefix /api/v1/agent derives workspace exclusively from the credential. Keep separate transports over the same domain service and repositories. Generate and test OpenAPI 3.1 from strict route schemas as each phase ships. No live endpoints in Phase 0.

| Human routes relative to workspace | Authorization |
|---|---|
| GET /dashboard, /analytics/{cash-flow,spending,income}, /wallets, /categories, /budgets, /savings-goals, /reviews, /transactions and /transactions/{id} | Active viewer, member or owner |
| POST /transactions, /transactions/batch, PATCH /transactions/{id}, POST /transactions/{id}/void | Member or owner. Members correct their own posted entries only, owners can correct any open entry. Shared review permission below. |
| POST /reviews/{id}/approve or /reject, POST /reviews/batch, PATCH /reviews/{id} | Member or owner for shared pending drafts. Reject unresolved duplicate warnings. |
| POST /imports, /imports/{id}/chunks, /imports/{id}/confirm, GET /imports/{id} | Member on own import or owner. POST /imports/{id}/reverse and GET /transactions/export require owner. |
| POST and PATCH /categories, /wallets, /budgets, /savings-goals and item paths | Owner manages structure. Members can create categories, add goal contributions, enter reconciliation observations and add monthly notes. |
| POST /periods/{id}/close or /reopen, /invitations, /credentials, /credentials/{id}/rotate or /revoke | Owner only with fresh verification. Role changes, archive and merge also require owner. |
| GET /transactions/{id}/history | Owner or permitted member. Protect audit access independently. |

| Agent route | Required scope |
|---|---|
| GET /wallets, GET /categories | wallets:read, categories:read respectively. Minimal lookup fields. |
| POST /drafts, POST /drafts/batch | drafts:write, up to 10 records. Source is agent. No direct posting. |
| GET /drafts | drafts:read for the credential's own queue |
| GET /transactions | transactions:read, opt-in and paginated |
| GET /summary, GET /spending/categories | summary:read, spending:read respectively |
| GET /budgets/status, GET /reviews/monthly | budgets:read, reviews:read respectively. Exclude private notes by default. |

No agent path grants approval, void, edit, close, reopen, export or raw SQL. Treat descriptions as untrusted text when consumed by another agent. A future MCP service calls this API with independent scopes.

## Example request

```http
POST /api/v1/agent/drafts
Authorization: Bearer <agent-secret>
Idempotency-Key: <unique-operation-id>
Content-Type: application/json

{"kind":"expense","amountIdr":"150000","walletId":"<wallet>","categoryId":"<category>","effectiveDate":"2026-12-21","description":"Popok bayi"}
```

201 returns data with id, status draft and warnings, plus requestId. Lists add nextCursor. Monetary values are decimal strings, percentages are integer basis points or null. Use strict schemas for parameters, query and body. Limit JSON to 32 KiB for ordinary financial requests and chunks, cap auth separately after measuring. Require Idempotency-Key for mutations with financial effects, including bulk operations and period changes. Require If-Match or expectedVersion on modifications. Reject unknown fields. A replay returns its original committed result only after fresh authorization.

Failures use {"error":{"code":"PERIOD_CLOSED","message":"Period is closed"},"requestId":"…"}. Translate codes in the UI. Use 400 malformed, 401 unauthenticated, 403 forbidden action, 404 missing or inaccessible object, 409 business conflicts, 412 stale version, 413 too large, 415 unsupported media type, 422 invalid fields, 429 throttled and 503 temporarily unavailable. Credentials, raw database errors and financial details stay out of errors and operational logs.
