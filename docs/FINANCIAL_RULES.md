# Financial invariants and proposed policy

**Phase 1 boundary** — Only dated, immutable opening amounts are available. The screen labels them explicitly. The temporary single source is the wallet row. No income or transaction API exists yet. See [migration boundary](DATABASE.md) before building the ledger.

All operations share the same server-side transaction service. The examples below are acceptance fixtures. Product policy choices remain subject to approval.

## Money and time

- Store positive whole IDR magnitudes and explicit kinds. Accept canonical digit strings on the wire. Reject decimals, exponent notation, unsupported currencies, ambiguous CSV grouping and values outside the approved bounds. Proposed maximum Rp999,999,999,999 per movement. No currency conversion.
- Parse and calculate with bigint. Bind validated canonical decimal text through an explicit SQL INTEGER cast. Enforce integer type and range. Read sums back as decimal text to avoid JS number coercion. Bound reporting windows, guard signed SQLite 64-bit aggregate overflow and fail closed. Never switch to REAL or SQLite total(). Ratios use integer scaling and round half away from zero at display only. Chart coordinates are presentation only.
- Store the civil effective date as YYYY-MM-DD and UTC instants for creation, approval, change and audit. Derive today in Asia/Jakarta, independent of device zone. Use half-open intervals. December 31 at 17:00 UTC is January 1 in Jakarta. No ordinary future posting. Future budgets are allowed.
- Proposed states are draft → pending_review → posted or rejected, plus posted → voided. Manual validated writes can post immediately. Warnings require review. Rejected and voided states are terminal. Drafts, pending rows, rejected rows and voids contribute zero. Never hard-delete financial history.

## Balance and reports

| Posted event of amount A | Wallet delta | Consolidated reporting |
|---|---|---|
| Opening | +A at effective date | Initial capital, no income |
| Income | +A | Income +A |
| Expense | −A | Expense +A |
| Transfer | −A source and +A destination together | Zero change across both, no income or expense |
| Transfer fee | −fee as linked expense | Expense +fee |
| Refund | +A linked to original expense | Negative expense on refund date in original category |
| Reconciliation adjustment | +A or −A with reason and owner confirmation | Separate variance, excluded from ordinary cash flow |
| Savings allocation | No wallet movement | Goal earmark only. A real movement is recorded separately as a transfer. |

A wallet balance on date D is the sum of all posted signed movements through D. Current includes today. Consolidated means all family assets, including archived history. A filter excluding a wallet changes the selected subtotal and must label transfers across its boundary. Opening is a dated, unique posted record per wallet, omitted for zero. No duplicated opening column. Require a zero balance before archiving a wallet. Internal transfers require distinct active same-workspace IDR wallets. Show a warning for an overdrawn asset wallet, require confirmation and a reconciliation note. Never infer a loan.

Income I sums ordinary income. Net expenses E sum expense and fee minus linked refunds. Cash flow = I − E. Savings rate = (I − E) × 100 / I, unavailable at zero income. Distinguish this rate from allocated savings and balance change. Expense refunds can make E negative. Reject refunds above the remaining expense, including concurrent claims. Block voiding a referenced expense until refunds are resolved. Date comparisons use the previous equal calendar period or equally long custom interval. Show the absolute change if the previous denominator is zero or negative.

Budget usage = eligible net expenses / allocation. Zero or missing allocation shows unbudgeted or unavailable. Compare integers before rounding. Below 80% is normal, 80% to below 100% approaching, 100% reached, above 100% exceeded. Overall cap is independent of category caps. Parent allocation is inclusive of its children. Within a parent, children reserve part of its limit. Reject children exceeding the parent. If no parent cap exists, count allocated children once. An explicit overall limit controls total remaining even with uncategorized spending. Without it, label the sum of distinct envelopes as allocated only. Needs, wants and goals are independent classifications. A linked savings contribution cannot count twice.

## Corrections and closing

Use optimistic versions. A posted edit voids the original and creates a linked replacement in the same commit, preserving old values and linked fee consistency. A duplicate action starts a new draft and new key. Void removes the original effect once. Never combine exclusion of a voided original with an extra opposite posting. Recheck both old and new periods and affected dependent records. A correction dated in an open period must never silently rewrite closed history. Freeze closed category rollups and labels in the review snapshot. Keep historical references during category merges.

Closing requires no unresolved review items or duplicates, wallet reconciliation, reviewed cash flow, budget and goals, and acknowledged notes. Owner confirms a versioned snapshot. Freeze financial writes including imports, reversals, backdating, goal changes and budget edits. Reopen with fresh owner verification, reason and audit. To preserve historical balances, reopen affected subsequent closed months newest first, then reclose chronologically. Any intervening change invalidates the prepared review.

## Independent fixture

Start A at Rp1,000,000 and B at Rp200,000. Transfer Rp300,000. Expect A 700,000, B 500,000, combined 1,200,000, income and expense zero. Add Rp2,500 fee from A, Rp100,000 food expense and Rp20,000 food refund to A. Expect A 617,500, B 500,000, E 82,500, I 0, flow −82,500, rate unavailable. A Rp100,000 food cap is exactly 80% used. A pending Rp150,000 draft changes nothing. Replaying any accepted request changes nothing. Recompute at each effective date and after a restore.
