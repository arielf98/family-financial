# Encrypted backups and recovery

D1 Free [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) covers seven days. It complements independent encrypted exports. Proposed targets are at most seven days of loss between successful manual exports and four hours to recover. The targets require a weekly operator routine, a backup before risky changes and a timed restore rehearsal. They are not guarantees.

## Encrypted export

[D1 export](https://developers.cloudflare.com/d1/best-practices/import-export-data/) locks the database and requires Account D1 Edit even for a backup. Schedule a quiet window and pause imports. Use the manual main-only database-backup workflow under the production lock. No automatic schedule. Keep private keys offline with an independent recovery copy. Pin the approved recipient public key and verify its fingerprint separately. Changing it needs security review.

1. Use an ephemeral clean runner or an authorized encrypted local machine. No untrusted checkout, caching, debug trace, shell echo or logs of SQL, signed download URLs or secrets. Use protected temporary storage outside Git with umask 077. Set a cleanup trap before starting. Stop on any error.
2. The [backup workflow](../.github/workflows/database-backup.yml) requires a private repository, main, the exact reviewed SHA, BACKUP confirmation and production enablement. It uses a dedicated D1 export token. A temporary generated config binds DB to the selected UUID. The [export helper](../scripts/ops/backup.mjs) uses the pinned [Wrangler D1 command](https://developers.cloudflare.com/d1/cli-commands/) with explicit local or remote targeting, suppresses output and checks nonempty size, known tables, history, movements view and database integrity.
3. A fresh keyring imports one armored public certificate with an independently pinned uppercase fingerprint. [GnuPG](https://www.gnupg.org/documentation/manuals/gnupg/GPG-Commands.html) encrypts before copying anything to the destination. No private key is permitted in the workflow. Only backup.sql.gpg and backup.sha256 are uploaded for one day. A 128 MiB SQL limit and 64 MiB ciphertext limit are deliberately below the database capacity. Arrange an approved alternative before reaching them. Never truncate a backup.
4. The owner downloads promptly, verifies the digest independently and tests decryption in isolation. A sidecar hash alone does not authenticate the sender. Preserve two encrypted offline copies on separate existing media, key and recovery copy stored separately. Suggested retention is eight weekly and three month-end copies subject to approval. Cleanup removes temporary files on ordinary exit and handled interrupts. Use encrypted ephemeral storage because crashes and forced termination can leave residue.

## Local commands

Use a trusted checkout matching the backup migrations, frozen dependencies, Node 24.13.1, GnuPG 2.x and gpgconf. Stop writers before a local export. The public certificate and a new absolute destination directory must be outside the repository. Keep the existing parent private. Use an unlocked, protected local keyring for verification. Never put a private key or passphrase on the command line. Provide the digest from a trusted independent record. These commands make no cloud calls.

```sh
pnpm build:api
pnpm test:recovery
# Optional owner operation on the current local development DB only
BACKUP_PUBLIC_KEY_FILE="$CERTIFICATE_PATH" BACKUP_FINGERPRINT="$VERIFIED_FINGERPRINT" BACKUP_DIR="$NEW_EXTERNAL_DIRECTORY" pnpm backup:local
# Verify in a disposable fresh target only
GNUPGHOME="$PRIVATE_KEYRING" BACKUP_FILE="$NEW_EXTERNAL_DIRECTORY/backup.sql.gpg" BACKUP_SHA256="$TRUSTED_DIGEST" pnpm restore:verify
```

The synthetic drill creates and destroys its own disposable keypair and two isolated D1 stores. The verifier accepts only a trusted export from the reviewed schema. It decrypts privately and reads SQL in a restricted in-memory SQLite database. The target is freshly migrated using local Wrangler. Prepared batches copy data in dependency order and repair category merge links after insertion. Fields are compared as text to preserve large integers. A partial failure discards the target. Sessions, invitations, challenges, passkeys and counters are omitted. Agent credentials are revoked and their digests replaced. Workspace revisions advance to invalidate old reviews. The drill verifies access with a disposable session inserted only in the synthetic target. Neither command promotes a target or resets an existing account. Physical identity verification and a separately authorized secure owner re-enrollment procedure are required before any cutover. A production re-enrollment tool is not included.

The separate owner-authorized financial CSV export uses date-bounded pages and safe text encoding. It omits secrets and is insufficient to recover memberships, relationships, audit and idempotency state. Treat CSV as private financial information. Ignore exports, local D1 state, credentials, keys and environment files in Git from the first implementation commit.

## Recovery drill and incident

1. Freeze writes and releases. Determine the last good timestamp, expected loss and affected records. Obtain explicit owner authorization before any production restore. Preserve a new encrypted snapshot of the damaged state if safe.
2. Verify independent digest and decrypt offline to a protected directory. Inspect the SQL in isolation, do not execute unknown or modified dumps. Restore into a fresh disposable local D1 using a dedicated recovery config with no production bindings or credentials. Never use public preview or untrusted CI.
3. Validate schema and migration history, quick_check and foreign_key_check, row counts, wallet sums, transfer conservation, period snapshots, import links and audit sequence. Verify prior session and credential invalidation. Test application reads on the recovered schema in a private isolated environment.
4. If needed, use a separately authorized replacement D1 within the Free quota. Inspect target UUID before loading. Use the same verified data-only restore policy and exclude old authentication state. Keep the former database intact for investigation. If using Time Travel instead, review the exact bookmark and consequences of overwriting subsequent changes with the owner. No automatic point-in-time rewind.
5. Invalidate restored sessions, challenges, invitations and agent tokens. Rotate secrets and check that revoked users and passkeys have not regained access. Reconcile legitimate later activity and idempotency records before retrying clients. Change the approved DB binding through the controlled release path, run read-only smoke and reconcile balances again. Reopen writes only with explicit sign-off. Record recovery time, loss and follow-up.
