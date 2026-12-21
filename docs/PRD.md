# Product brief · proposed initial release

A small family shares one financial picture while each person has a separate identity. Default language is Bahasa Indonesia (id-ID), with English available. Default money is whole IDR. The household day follows Asia/Jakarta.

## Jobs and acceptance scenarios

| Job | What success looks like |
|---|---|
| Record a purchase while shopping | Open Add from anywhere, type digits, choose a frequent category, verify wallet and date, save. Target median 5–10 seconds on a familiar phone, one posted expense even after a retry. |
| Know what is available | See current included wallet balances, period-end balance, income, net expenses, net cash flow, savings rate, budget remaining, recent activity and strongest category. A privacy control masks amounts across the screen, tooltips and accessible labels. |
| Explain a change | Compare like periods, drill from a chart or budget into the exact contributing rows. Deterministic insights cite the compared figures. A zero or missing denominator has an explicit unavailable state. |
| Share work safely | Owner invites individuals. Members record, correct and review together. Viewers can inspect shared results. One family cannot inspect another's data. |
| Import a statement | Map, edit and select rows before confirming. Repeating a request resumes safely. Warnings stay out of balances. A reversal only affects eligible records in that import. |
| Ask an external agent | “Popok 150 ribu, makan 75 ribu, listrik 350 ribu” yields three proposed expenses. Wallet balance changes by Rp575,000 only after human approval of all three. |
| Plan and close a month | Allocate spending limits and savings, reconcile wallets, resolve the inbox and record notes. An owner closes the period and can explicitly reopen with a reason. |

## Information and scope

- Overview → Transactions, Analytics, Budget, Review, Wallets, Savings goals, Import, Settings. Quick add stays reachable. Activity supports indexed filters, bulk review and categorization, detail history, duplicate-as-new, edit and void.
- Settings covers profile, workspace, roles, invitations, API access, export, language, theme, passkeys and sessions. Owner-only actions require current authorization.
- Seed a translated, editable two-level expense tree covering household, food, transport, children, health, personal, entertainment, financial obligations, social and miscellaneous needs. Include all requested subcategories. Seed salary, bonus, THR, freelance, business, interest and other income. No sample finances in production.
- Bank, cash, e-wallet, savings and investment cash balances are assets. Market valuations, lending, credit cards, recurring execution, attachments, multi-currency conversion, automated offline writes and an MCP transport are deferred. An embedded chatbot and paid services are outside scope.
- Retain every requested phase as a separate acceptance gate. A design image, synthetic fixture or disconnected control cannot satisfy a feature gate.

## Evidence to collect

Time five routine entries per participant after familiarization. Check keyboard-only operation, screen reader reading order, zoom, light/dark contrast and widths from 320 px. Reconcile fixture balances against an independent calculation after edits, reversals, closing and restore. Measure query costs and CPU on synthetic workloads before real data. Keep measurements local and free of personal event tracking.
