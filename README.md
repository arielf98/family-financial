# My Small Family

[GitHub Actions runs](https://github.com/arielf98/family-financial/actions/workflows/ci.yml) · [Pipeline and release controls](docs/CI_CD.md)

**Phase 6 · local security and recovery verification**. Invited family members use passkeys to manage wallets, categories and whole-IDR transactions. The overview shows current and historical balances, cash flow, net expenses, savings rate and recent activity. Use fictional data. CSV review, history, reversal, filtered export and interactive analytics are available locally. Monthly budgets, savings allocations, reconciliation and closing are available under **Rencana**. The **Agen** page supports local structured drafts and review. Deployment remains a separate milestone.

## Run locally

Use Node 24.13 or a newer patched 24.x and pnpm 11.25.0. No Cloudflare account or paid service is needed for this local setup.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate:local
pnpm owner:local
pnpm dev
```

1. In a private interactive terminal, run the owner command only for initial enrollment. It issues a single-use code valid for 15 minutes. Reissuing before enrollment invalidates the previous owner invitation. An existing owner blocks this operation. Do not send the code to chat or put it in an environment file.
2. Open [localhost:5173](http://localhost:5173) using the exact hostname. Select **Gunakan undangan**, enter the code and enroll with your device. A reload requires a new passkey login. Use **Keluarga → Tambah passkey** to register a separate backup authenticator while the login is fresh. Keep access to that device.
3. Use **Keluarga → Undang anggota** for a member or viewer. Hand over the invitation privately. Localhost invitations only work on the same host, e.g. a separate browser profile. The API listens at http://127.0.0.1:8787 and uses local D1 state under apps/api/.wrangler. Keep the dev server loopback-only.
4. For future runs use pnpm dev and **Masuk dengan passkey**. The local passkey will not work on a different production RP ID. No password reset or public sign-up flow exists. No real data until release gates pass.

## Try the ledger

1. Use **Dompet → Tambah dompet** to create two fictional wallets. Migration 0001 also converts existing local openings. Once migrated, keep the Phase 2 API and schema together.
2. Use **Catat transaksi** to record income, an expense or a transfer. Enter ungrouped digits. Verify the IDR preview and the Jakarta date. A fee is a separate linked expense.
3. Select an expense to record a refund. Use **Aktivitas** for private search, filters, correction history, duplication and voiding. Correcting a posted item preserves the previous version. Set the status filter to include voided records to inspect them.
4. Compare **Beranda** (all wallets) with **Dompet** (selected subtotal). The eye control masks displayed money. Free text remains visible. Keep financial information out of descriptions when sharing a screen.

## Try imports and analytics

- Choose **Impor → Unduh contoh CSV** with a fictional wallet. Use a file with a header, IDR entries only, at most 300 rows and 2 MiB. Select the date, number and sign conventions. Three optional mapping slots store field positions and conventions on this browser. Check the direction of each movement and the totals. Exclude internal transfers and refunds and enter them through the ledger to preserve links.
- Repair dates, amounts and categories or exclude rows. Use **Periksa duplikat**. No money moves during staging. Inspect the server preview and explicitly confirm the selected rows. A repeated bank reference must be excluded. An otherwise similar payment needs individual selection and an acknowledgment.
- Use **Riwayat impor** to resume a staged preview. After interruption during upload, select the same file, wallet, mapping and corrections to reuse the matching partial batch. Original files are never sent. Only unchanged, open batches without active refunds can be reversed. The owner must sign in again if the five-minute freshness window has expired.
- Choose **Analitik** to compare periods and open the records behind a group or interval. Use **Aktivitas → Ekspor CSV** to download the applied filter with fresh owner access. Exports use positive magnitudes, separate kind/status fields and spreadsheet-safe text. They are reports, not signed statement import templates or backups. Keep downloads private.

## Plan and close a fictional month

1. Open **Rencana → Anggaran** as owner. Select a month, set an overall limit and add category limits. The total includes each parent once. Use the copy confirmation to replace the selected month with the previous budget.
2. Under **Tabungan**, set a target and a due date. An allocation earmarks money without moving cash. Linking a posted transfer permanently protects the transfer against edits and voids. Release an allocation to reduce the earmark.
3. Under **Tinjauan**, compare totals with the previous month, finish outstanding imports, check each end balance against a separate statement and add a note. Discard removes an entire staged preview including other months. It never reverses posted transactions.
4. After month end in Jakarta, an owner who signed in within the last five minutes can confirm the checklist and lock that month and all earlier dates. Reopen newer closed months first and supply a reason. Earlier closing reports remain available under **Riwayat penutupan**. Sign out and sign back in for fresh verification.

## Try agent review locally

1. Sign in as the owner and open **Agen → Kunci API** within five minutes. Choose a short lifetime and only the scopes needed. Draft submission is selected by default. Grant wallet and category lookup only when the agent needs IDs.
2. Store the one-time key in a local secret manager. Keep it out of chat, browser storage, screenshots, logs, URLs and Git. Closing the panel or hiding the tab clears the display. Rotate a lost key or revoke it immediately.
3. A trusted local server client can use the [agent API](docs/API.md#phase-5-local-endpoints) and [OpenAPI 3.1 contract](docs/openapi.json) against the loopback Worker. Use synthetic inputs. The Worker accepts structured data. Language processing stays outside the app.
4. Choose **Agen → Draf agen → Perbarui**. Check each description, date, amount, wallet, fee and category against independent evidence. Edit if required. Select up to ten proposals, choose approval or rejection and confirm. A possible duplicate needs a separate acknowledgment. Verify the resulting totals in **Beranda** and filter **Aktivitas** by source.
5. Review and reject any outstanding proposals from revoked credentials. Resolve pending drafts before closing a month. The integration and browser tests run the complete example without requiring a personal key.

## Verify locally

Stop the dev server before running Playwright so port 5173 is free. The test suite uses a separate temporary D1 database, virtual authenticators and synthetic records. Install Chromium once with pnpm exec playwright install chromium or point MSF_CHROMIUM to a compatible executable. Local macOS runs can use installed Chrome.

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
pnpm test:recovery
pnpm test:ops
```

The hosted CI gate also uses pnpm audit --audit-level high with registry access. Offline verification checks dependency integrity separately.

pnpm build:api is a Wrangler dry run. pnpm build:web emits a local-only dist. The [checks workflow](.github/workflows/ci.yml) receives no deployment secrets. Only credential-free GitHub verification is authorized. Leave deployment switches off. Never use the current bindings or URLs for production. The isolated [backup drill](docs/BACKUP_RECOVERY.md) requires GnuPG 2.x and gpgconf. The [release tests](docs/CI_CD.md) use Node, Ruby with Psych, Bash and local Miniflare. See the [security review](docs/SECURITY_AUDIT.md) for outstanding gates.

## Design and operating procedures

1. [Product scope](docs/PRD.md) and [static desktop and mobile wireframes](docs/WIREFRAMES.html) · open the HTML locally.
2. [Architecture, compatibility and resource estimates](docs/ARCHITECTURE.md) and [security decisions](docs/SECURITY.md).
3. [Data model](docs/DATABASE.md), [financial rules and examples](docs/FINANCIAL_RULES.md) and [API boundaries](docs/API.md).
4. [Design system](docs/DESIGN_SYSTEM.md), [phase gates](docs/IMPLEMENTATION_PLAN.md) and [current evidence](docs/PROGRESS.md).
5. [Release setup](docs/DEPLOYMENT.md), [GitHub Actions](docs/CI_CD.md), [migrations](docs/DATABASE_MIGRATIONS.md) and [recovery](docs/BACKUP_RECOVERY.md).
