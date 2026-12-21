# Backup and recovery proposal

D1 Free [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) covers seven days. It complements independent encrypted exports. Proposed targets are at most seven days of loss between successful manual exports and four hours to recover. The targets require a weekly operator routine, a backup before risky changes and a timed restore rehearsal. They are not guarantees.

## Encrypted export

[D1 export](https://developers.cloudflare.com/d1/best-practices/import-export-data/) locks the database and requires Account D1 Edit even for a backup. Schedule a quiet window and pause imports. Use the manual main-only database-backup workflow under the production lock. No automatic schedule. Keep private keys offline with an independent recovery copy. Pin the approved recipient public key and verify its fingerprint separately. Changing it needs security review.

1. Use an ephemeral clean runner or an authorized encrypted local machine. No untrusted checkout, caching, debug trace, shell echo or logs of SQL, signed download URLs or secrets. Use protected temporary storage outside Git with umask 077. Set a cleanup trap before starting. Stop on any error.
2. From apps/api with production configuration verified, use the [Wrangler export](https://developers.cloudflare.com/d1/cli-commands/) command below. Check exit status, nonzero size and expected schema using a quiet local validator. Never display rows. Record only sanitized metadata.
3. Encrypt with a verified local public-key tool such as GnuPG using an independently verified recipient fingerprint and trusted keyring. Check exit status and ciphertext. Upload only the specific encrypted file and its SHA-256 digest, never a directory. Keep at most one day in Actions and stay within storage allowance. Skip artifact storage entirely if the size or confidentiality policy is unsuitable. Treat even encrypted public artifacts as permanently downloadable.
4. Remove plaintext, partial outputs and sensitive logs on every exit. Owner downloads promptly, verifies digest, decrypts and tests in isolation. Keep two encrypted offline copies on separate existing media with the decryption key stored separately. Mark verified only after a successful test. Keep eight weekly and three month-end copies subject to owner approval. Do not depend on short-lived artifacts.

```sh
# Proposed commands inside a protected temporary workspace, variables prevalidated
pnpm exec wrangler d1 export DB --env production --remote --output "$PRIVATE_DIR/backup.sql"
test -s "$PRIVATE_DIR/backup.sql"
gpg --batch --encrypt --recipient "$VERIFIED_RECIPIENT" --output "$PRIVATE_DIR/backup.sql.gpg" "$PRIVATE_DIR/backup.sql"
test -s "$PRIVATE_DIR/backup.sql.gpg"
```

The separate owner-authorized financial CSV export uses date-bounded pages and safe text encoding. It omits secrets and is insufficient to recover memberships, relationships, audit and idempotency state. Treat CSV as private financial information. Ignore exports, local D1 state, credentials, keys and environment files in Git from the first implementation commit.

## Recovery drill and incident

1. Freeze writes and releases. Determine the last good timestamp, expected loss and affected records. Obtain explicit owner authorization before any production restore. Preserve a new encrypted snapshot of the damaged state if safe.
2. Verify independent digest and decrypt offline to a protected directory. Inspect the SQL in isolation, do not execute unknown or modified dumps. Restore into a fresh disposable local D1 using a dedicated recovery config with no production bindings or credentials. Never use public preview or untrusted CI.
3. Validate schema and migration history, integrity_check and foreign_key_check, row counts, wallet sums, transfer conservation, period snapshots, import links and audit sequence. Verify prior session and credential invalidation. Test application reads on the recovered schema in a private isolated environment.
4. If needed, use a separately authorized replacement D1 within the Free quota. Inspect target UUID before loading. The Wrangler pattern for isolated restore is below. Keep the former database intact for investigation. If using Time Travel instead, review the exact bookmark and consequences of overwriting subsequent changes with the owner. No automatic point-in-time rewind.
5. Invalidate restored sessions, challenges, invitations and agent tokens. Rotate secrets and check that revoked users and passkeys have not regained access. Reconcile legitimate later activity and idempotency records before retrying clients. Change the approved DB binding through the controlled release path, run read-only smoke and reconcile balances again. Reopen writes only with explicit sign-off. Record recovery time, loss and follow-up.

```sh
# Run from a separate recovery directory with DB explicitly bound to a disposable target
pnpm exec wrangler d1 execute DB --local --file "$PRIVATE_DIR/verified.sql"
```

A failed deployment alone never authorizes a database restore. Follow [migration recovery](DATABASE_MIGRATIONS.md) and [application rollback](DEPLOYMENT.md) separately.
