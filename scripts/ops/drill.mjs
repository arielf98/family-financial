import {
  unlinkSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  cpSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import {
  root,
  files,
  requireSafe,
  quiet,
  temporary,
  sha,
  migrations,
  wrangler,
  checksum,
} from "./tools.mjs";
import { backup, seal, decrypt, tables, ephemeral } from "./backup.mjs";

const dbId = randomUUID();
function local(dir) {
  mkdirSync(dir);
  cpSync(migrations, join(dir, "migrations"), { recursive: true });
  writeFileSync(
    join(dir, "wrangler.json"),
    JSON.stringify({
      name: "msf-isolated",
      compatibility_date: "2026-12-16",
      d1_databases: [
        {
          binding: "DB",
          database_id: dbId,
          database_name: "msf-drill",
          remote: false,
        },
      ],
    }),
  );
  quiet(wrangler, ["d1", "migrations", "apply", "DB", "--local"], dir);
  return dir;
}
const worker = (dir) =>
  new Miniflare(
    convertV4MiniflareOptions({
      host: "127.0.0.1",
      modules: true,
      scriptPath: join(root, "apps/api/dist/index.js"),
      compatibilityDate: "2026-12-16",
      resourcePersistencePath: join(dir, ".wrangler/state/v3"),
      cf: false,
      logRequests: false,
      d1Databases: { DB: dbId },
      bindings: { VERSION: "local", APP_ORIGIN: "http://localhost:5173" },
    }),
  );
const w = randomUUID(),
  owner = randomUUID(),
  a = randomUUID(),
  b = randomUUID(),
  category = randomUUID(),
  move = randomUUID(),
  batch = randomUUID(),
  expense = randomUUID(),
  agent = randomUUID();
const key = () => randomBytes(32).toString("hex");
const session = key(),
  machine = key(),
  op = randomUUID();
const time = Math.floor(Date.now() / 1000);
async function fixture(db) {
  const statement = (sql, ...values) => db.prepare(sql).bind(...values);
  const tx = (
    id,
    kind,
    amount,
    wallet,
    destination = null,
    related = null,
    group = null,
    source = "manual",
  ) =>
    statement(
      "INSERT INTO transactions(id,workspace,kind,amount,day,wallet,destination,category,member,creator,source,related,created) VALUES(?,?,?,?,'2024-02-12',?,?,?,?,?,?,?,?)",
      id,
      w,
      kind,
      amount,
      wallet,
      destination,
      group,
      owner,
      owner,
      source,
      related,
      time,
    );
  await db.batch([
    statement(
      "INSERT INTO workspaces(id,name,revision) VALUES(?,'Synthetic',8)",
      w,
    ),
    statement(
      "INSERT INTO members(id,workspace,name,role) VALUES(?,?,'Operator','owner'),(?,?,'Disabled','member')",
      owner,
      w,
      randomUUID(),
      w,
    ),
    statement(
      "UPDATE members SET disabled=1 WHERE workspace=? AND role='member'",
      w,
    ),
    ...[a, b].map((wallet) =>
      statement(
        "INSERT INTO wallets(id,workspace,name,normalized,kind,color,icon,owner,included,opening,opened) VALUES(?,?,?,?,'bank','blue','bank',?,1,0,'2024-02-12')",
        wallet,
        w,
        wallet,
        wallet,
        owner,
      ),
    ),
    statement(
      "INSERT INTO categories(id,workspace,name,normalized,kind,color,icon) VALUES(?,?,'Food','food','expense','blue','cart')",
      category,
      w,
    ),
    tx(randomUUID(), "opening", 1000000, a, null, null, null, "system"),
    tx(randomUUID(), "opening", 200000, b, null, null, null, "system"),
    tx(move, "transfer", 300000, a, b),
    tx(randomUUID(), "fee", 2500, a, null, move),
    tx(expense, "expense", 100000, a, null, null, category, "csv"),
    tx(randomUUID(), "refund", 20000, a, null, expense, category),
    statement(
      "INSERT INTO import_batches(id,workspace,actor,wallet,filename,manifest,expected,total,status,accepted,created) VALUES(?,?,?,?,'example.csv','[]',1,1,'posted',1,?)",
      batch,
      w,
      owner,
      a,
      time,
    ),
    statement(
      "INSERT INTO import_rows VALUES(?,?,?,0,2,'2024-02-12',100000,'expense',?,?,?,?)",
      expense,
      w,
      batch,
      category,
      "Synthetic 'quoted'\nline",
      "",
      "",
    ),
    statement("INSERT INTO financial_periods VALUES(?,'2024-02',1)", w),
    statement(
      "INSERT INTO close_snapshots VALUES(?,'2024-02',8,?,?,?)",
      w,
      owner,
      time,
      JSON.stringify({ month: "2024-02", current: { expenses: "82500" } }),
    ),
    statement(
      "INSERT INTO audit(id,workspace,actor,action,resource,created,request_id,operation,digest) VALUES(?,?,?,'import-confirm',?,?,?,?,?)",
      randomUUID(),
      w,
      owner,
      batch,
      time,
      randomUUID(),
      op,
      sha(op),
    ),
    statement(
      "INSERT INTO sessions VALUES(?,?,?,?)",
      sha(session),
      owner,
      time + 900,
      time,
    ),
    statement(
      "INSERT INTO challenges VALUES(?,?,'login','','http://localhost:5173',?)",
      randomUUID(),
      key(),
      time + 120,
    ),
    statement(
      "INSERT INTO invitations VALUES(?,?,'Fixture','member',?,?,NULL)",
      sha(key()),
      w,
      time + 900,
      owner,
    ),
    statement("INSERT INTO passkeys VALUES(?,?,?,0)", key(), owner, key()),
    statement(
      "INSERT INTO agent_keys(id,workspace,name,issuer,scopes,digest,created,expires) VALUES(?,?,'Fixture',?,?,?,?,?)",
      agent,
      w,
      owner,
      '["wallets:read"]',
      sha(machine),
      time,
      time + 900,
    ),
  ]);
  const later = randomUUID();
  await db.batch([
    ...Array.from({ length: 82 }, (_, i) =>
      statement(
        "INSERT INTO categories(id,workspace,name,normalized,kind,color,icon,archived) VALUES(?,?,?,?,'expense','blue','cart',1)",
        randomUUID(),
        w,
        "Archived " + i,
        "archived " + i,
      ),
    ),
    statement(
      "INSERT INTO categories(id,workspace,name,normalized,kind,color,icon) VALUES(?,?,'Merged','merged','expense','blue','cart')",
      later,
      w,
    ),
    statement(
      "UPDATE categories SET merged=? WHERE archived=1 AND workspace=?",
      later,
      w,
    ),
  ]);
}
async function restore(db, src) {
  requireSafe(
    src.prepare("SELECT count(*) n FROM d1_migrations").get().n ===
      files.length,
    "MATCH_BACKUP_REVISION",
  );
  requireSafe(
    (await db.prepare("SELECT count(*) n FROM workspaces").first("n")) === 0,
    "TARGET_NOT_EMPTY",
  );
  src.exec(
    "UPDATE agent_keys SET revoked=coalesce(revoked,unixepoch()),digest=lower(hex(randomblob(32))); UPDATE workspaces SET revision=revision+1",
  );
  for (const table of tables) {
    const categories = table === "categories";
    const query = src.prepare(
      "SELECT * FROM " +
        table +
        (categories ? " ORDER BY parent IS NOT NULL,rowid" : " ORDER BY rowid"),
    );
    query.setReadBigInts(true);
    const columns = query.columns().map((c) => c.name);
    requireSafe(
      columns.every((c) => /^[a-z_]+$/.test(c)),
      "COLUMN_INVALID",
    );
    const insert = db.prepare(
      "INSERT INTO " +
        table +
        " (" +
        columns.map((c) => '"' + c + '"').join() +
        ") VALUES (" +
        columns.map(() => "?").join() +
        ")",
    );
    const rows = [];
    for (const row of query.iterate()) {
      rows.push(
        insert.bind(
          ...columns.map((c) =>
            categories && c === "merged"
              ? null
              : typeof row[c] === "bigint"
                ? String(row[c])
                : row[c],
          ),
        ),
      );
      if (rows.length === 40) await db.batch(rows.splice(0));
    }
    if (rows.length) await db.batch(rows.splice(0));
    // A merge can reference a later category in another batch.
    if (categories) {
      const merge = db.prepare(
        "UPDATE categories SET merged=? WHERE workspace=? AND id=?",
      );
      for (const row of src
        .prepare(
          "SELECT id,workspace,merged FROM categories WHERE merged IS NOT NULL",
        )
        .iterate()) {
        rows.push(merge.bind(row.merged, row.workspace, row.id));
        if (rows.length === 40) await db.batch(rows.splice(0));
      }
      if (rows.length) await db.batch(rows);
    }
    // Compare every restored value as text, including integers beyond JS safe range.
    const select =
      "SELECT " +
      columns.map((c) => 'CAST("' + c + '" AS TEXT)').join() +
      " FROM " +
      table +
      (categories ? " ORDER BY id" : " ORDER BY rowid");
    let offset = 0;
    for (;;) {
      const chunk = await db
        .prepare(select + " LIMIT 80 OFFSET ?")
        .bind(offset)
        .raw();
      const expected = src.prepare(select + " LIMIT 80 OFFSET ?");
      expected.setReturnArrays(true);
      requireSafe(
        JSON.stringify(chunk) === JSON.stringify(expected.all(offset)),
        "ROW_MISMATCH",
      );
      if (chunk.length < 80) break;
      offset += chunk.length;
    }
    const count = src.prepare("SELECT count(*) n FROM " + table).get().n;
    requireSafe(
      (await db.prepare("SELECT count(*) n FROM " + table).first("n")) ===
        count,
      "ROW_COUNT",
    );
  }
  for (const name of ephemeral)
    requireSafe(
      (await db.prepare("SELECT count(*) n FROM " + name).first("n")) === 0,
      "AUTH_RESTORED",
    );
  requireSafe(
    !(await db.prepare("PRAGMA foreign_key_check").first()) &&
      (await db.prepare("PRAGMA quick_check").first("quick_check")) === "ok",
    "TARGET_INTEGRITY",
  );
}
async function verify(mf, db) {
  const get = (path, token) =>
    mf.dispatchFetch("http://localhost/api/v1/" + path, {
      headers: { Authorization: "Bearer " + token },
    });
  requireSafe(
    (await get("auth/session", session)).status === 401,
    "STALE_SESSION",
  );
  requireSafe(
    (await get("agent/wallets", "msf_" + agent + "." + machine)).status === 401,
    "STALE_AGENT",
  );
  requireSafe(
    (await db
      .prepare("SELECT count(*) n FROM members WHERE disabled=1")
      .first("n")) === 1,
    "DISABLED_USER",
  );
  requireSafe(
    (await db
      .prepare("SELECT operation FROM audit WHERE resource=?")
      .bind(batch)
      .first("operation")) === op,
    "RECEIPT",
  );
  requireSafe(
    (await db
      .prepare(
        "SELECT t.id FROM import_rows r JOIN transactions t ON t.id=r.id AND t.workspace=r.workspace",
      )
      .first("id")) === expense,
    "IMPORT_LINK",
  );
  requireSafe(
    (await db
      .prepare("SELECT sum(delta) n FROM movements WHERE day='2024-02-12'")
      .first("n")) === 1117500,
    "CONSERVATION",
  );
  const fresh = key();
  await db
    .prepare("INSERT INTO sessions VALUES(?,?,?,?)")
    .bind(sha(fresh), owner, time + 900, time)
    .run();
  const read = async (path) => {
    const r = await get("workspaces/" + w + path, fresh);
    requireSafe(r.status === 200, "RECOVERY_READ");
    return (await r.json()).data;
  };
  const family = await read("/foundation"),
    metrics = await read("/dashboard?from=2024-02-01&to=2024-02-29"),
    snapshot = await read("/planning?month=2024-02");
  requireSafe(
    family.wallets.find((x) => x.id === a)?.balance === "617500" &&
      family.wallets.find((x) => x.id === b)?.balance === "500000",
    "WALLET_MISMATCH",
  );
  requireSafe(
    metrics.current === "1117500" &&
      metrics.summary.expenses === "82500" &&
      metrics.summary.income === "0" &&
      snapshot.closed &&
      snapshot.version === 8 &&
      snapshot.current.expenses === "82500",
    "REPORT_MISMATCH",
  );
}
async function drill(dir) {
  const origin = local(join(dir, "source"));
  const source = worker(origin);
  try {
    await fixture(await source.getD1Database("DB"));
  } finally {
    await source.dispose();
  }
  const file = join(dir, "fixture.sql");
  quiet(wrangler, ["d1", "export", "DB", "--local", "--output", file], origin);
  const home = join(dir, "keys");
  mkdirSync(home, { mode: 0o700 });
  const gpg = (args) =>
    quiet("gpg", ["--no-options", "--homedir", home, "--batch", ...args], dir);
  try {
    gpg([
      "--pinentry-mode",
      "loopback",
      "--passphrase",
      "",
      "--quick-generate-key",
      "Disposable Drill <fixture@example.invalid>",
      "future-default",
      "default",
      "1d",
    ]);
    const fingerprint = gpg(["--with-colons", "--list-keys"])
      .split("\n")
      .find((s) => s.startsWith("fpr:"))
      .split(":")[9];
    const pub = gpg(["--armor", "--export", fingerprint]);
    let rejected = false;
    try {
      seal(dir, file, pub, "A".repeat(40));
    } catch (e) {
      rejected = e.message === "RECIPIENT_MISMATCH";
    }
    requireSafe(rejected, "WRONG_RECIPIENT_ACCEPTED");
    const encrypted = join(dir, "encrypted");
    unlinkSync(file);
    const hash = await backup(
      join(origin, "wrangler.json"),
      null,
      pub,
      fingerprint,
      encrypted,
    );
    const output = join(encrypted, "backup.sql.gpg");
    requireSafe(
      readFileSync(join(encrypted, "backup.sha256"), "utf8").trim() ===
        hash + "  backup.sql.gpg",
      "DIGEST_FILE",
    );
    console.log("Synthetic D1 export and GPG encryption passed");
    const damaged = join(dir, "damaged.gpg"),
      bytes = readFileSync(output);
    bytes[bytes.length - 10] ^= 1;
    writeFileSync(damaged, bytes);
    for (const [index, expected] of [hash, checksum(damaged)].entries()) {
      const bad = join(dir, "negative" + index);
      mkdirSync(bad);
      let blocked = false;
      try {
        decrypt(bad, damaged, expected, home);
      } catch (e) {
        blocked = e.message === (index ? "TOOL_FAILED" : "DIGEST_MISMATCH");
      }
      requireSafe(blocked, "CORRUPTION_ACCEPTED");
    }
    const restored = decrypt(dir, output, hash, home);
    const target = worker(local(join(dir, "target")));
    try {
      const db = await target.getD1Database("DB");
      await restore(db, restored);
      await verify(target, db);
      console.log(
        "Recovery passed: tamper rejection, tables, integrity, audit, import, balances, close snapshot, credential invalidation and Worker reads",
      );
    } finally {
      restored.close();
      await target.dispose();
    }
  } finally {
    quiet("gpgconf", ["--homedir", home, "--kill", "all"], dir);
  }
}
const started = Date.now();
async function verifyBackup(dir) {
  const { BACKUP_FILE, BACKUP_SHA256, GNUPGHOME } = process.env;
  requireSafe(
    BACKUP_FILE?.startsWith("/") && GNUPGHOME?.startsWith("/"),
    "ABSOLUTE_PATH_REQUIRED",
  );
  const src = decrypt(dir, BACKUP_FILE, BACKUP_SHA256, GNUPGHOME);
  const target = worker(local(join(dir, "target")));
  try {
    await restore(await target.getD1Database("DB"), src);
    console.log("Disposable recovery verified");
  } finally {
    src.close();
    await target.dispose();
  }
}
try {
  await temporary(process.argv[2] === "--verify" ? verifyBackup : drill);
  console.log("Drill duration (ms)", Date.now() - started);
} catch (e) {
  console.error(
    "Drill failed",
    /^[A-Z_]+$/.test(e.message) ? e.message : "ISOLATED_CHECK",
    e.stack.match(/drill\.mjs:\d+/)?.[0],
  );
  process.exitCode = 1;
}
