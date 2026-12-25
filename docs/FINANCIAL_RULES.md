# Financial invariants and proposed policy

**Phase 2 local policy** — The ledger is authoritative. Active postings alone contribute to balances. New records use positive whole rupiah up to Rp999,999,999,999, with a separate optional fee under the same bound. The dashboard consolidates every wallet. The wallet page shows a selected subtotal. Calendar filters include both dates, up to 366 days. The current overdraft guard requires a note and confirmation for each operation worsening a negative ending balance. Backdated changes are checked against closed periods but historical daily overdrafts are not scanned. Review historical balances separately.

All operations share the same server-side transaction service. The examples below are acceptance fixtures. Product policy choices remain subject to approval.

## Phase 3 imports and reporting

Import income and expense only. Debit and negative amounts default to expense. The inverted setting swaps direction. Exactly one split column must be nonzero. Reject nonzero fractions, exponent notation and malformed grouping. Choose either Indonesian or international grouping explicitly. A file without an identified currency column is assumed to contain IDR. Never infer a transfer, refund or exchange rate from free text.

The current wallet guard evaluates the net effect of the complete selection. Totals include all posted signed amounts. A refund can make an expense group negative. Use signed rows when a pie would misrepresent such a breakdown. Net cash flow excludes openings and internal transfers. Closing balance includes openings. Savings rate and growth use integer basis points. Zero income hides savings rate, and a nonpositive growth baseline shows only the absolute change. Averages divide net expenses by inclusive calendar days or distinct months touched, including empty periods, rounded to the nearest whole rupiah. Weeks run Monday through Sunday with partial endpoints clipped. Growth in the detail list compares adjacent displayed intervals. Recurring income is an optional manual label, never an inferred posting schedule.

## Money and time

- Store positive whole IDR magnitudes and explicit kinds. Accept canonical digit strings on the wire. Reject decimals, exponent notation, unsupported currencies, ambiguous CSV grouping and values outside the approved bounds. Proposed maximum Rp999,999,999,999 per movement. No currency conversion.
- Parse and calculate with bigint. Bind validated canonical decimal text through an explicit SQL INTEGER cast. Enforce integer type and range. Read sums back as decimal text to avoid JS number coercion. Bound reporting windows, guard signed SQLite 64-bit aggregate overflow and fail closed. Never switch to REAL or SQLite total(). Ratios use integer scaling and round half away from zero at display only. Chart coordinates are presentation only.
- Store the civil effective date as YYYY-MM-DD and UTC instants for creation, approval, change and audit. Derive today in Asia/Jakarta, independent of device zone. Use inclusive civil days for date-only filters and half-open intervals for timestamps. December 31 at 17:00 UTC is January 1 in Jakarta. No ordinary future posting. Future budgets are allowed.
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

## Local planning semantics

- The dashboard plots only the chosen dates. Its monthly cap panel always identifies the whole month containing the end date. A missing or zero cap supplies no denominator. A zero parent does not reserve or constrain child allocations. An overall cap can differ from assigned category limits. Fees have no category and count toward the overall cap.
- A goal starts on the first day of the chosen open month. Month-end progress sums dated contributions less releases through that date. Backdated releases may never turn any later daily closing allocation negative. A goal is a planning commitment and can differ from available cash. Linking requires a matching posted incoming transfer, full amount and day. The allocation never posts another transaction. Releasing funds leaves the original transfer link intact.
- Reconciliation records the signed observed IDR balance and the computed balance at entry. Both must match the amount derived from movements at close. There is no automatic adjustment. A discrepancy requires investigation and correction in the ledger.
- Closing is available for an ended month with a note, all reconciliations matched and the full checklist confirmed. Pending transactions and staged CSV rows through the cutoff block closing, including older unfinished work. A subsequent close preserves older locked dates. Each report freezes the reviewed amounts, names, classifications and notes. Live activity filters still follow the current catalog.

## Local agent proposals

A structured proposal is an expense, income or internal transfer with an optional separate transfer fee. Refunds and opening balances keep their existing human workflows. No draft, edit, warning or rejection affects posted metrics. At review a member or owner selects up to ten IDs with expected versions. The server validates the live workspace revision, credential status, locks, active references, duplicate warnings and combined wallet deltas. Same wallet, civil day, kind and amount produce a conservative warning even if descriptions differ. Each flagged ID requires acknowledgment. A worsening negative ending balance also requires a note and separate confirmation. The approver is the recorded member and creator. The original agent, key generation, submitted values and subsequent human decisions remain traceable.

A single guarded D1 batch posts the selected entries and transitions their drafts or rolls back the entire operation. Each transfer has one principal and an optional linked fee. Repeated approval cannot create another principal. Closing counts pending agent drafts through the cutoff. Disabled credentials leave outstanding drafts for rejection. A key rotation keeps the same agent identity and queue.

## Independent fixture

Start A at Rp1,000,000 and B at Rp200,000. Transfer Rp300,000. Expect A 700,000, B 500,000, combined 1,200,000, income and expense zero. Add Rp2,500 fee from A, Rp100,000 food expense and Rp20,000 food refund to A. Expect A 617,500, B 500,000, E 82,500, I 0, flow −82,500, rate unavailable. A Rp100,000 food cap is exactly 80% used. A pending Rp150,000 draft changes nothing. Replaying any accepted request changes nothing. Recompute at each effective date and after a restore.
