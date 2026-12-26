import { Hono } from "hono";
import {
  batchAction,
  batchInput,
  chunk,
  chunkSize,
  canonicalChunk,
  confirmBatch,
  id,
  jakartaDate,
  type Batch,
  type ReviewRow,
} from "@msf/shared";
import {
  body,
  digest,
  fresh,
  ok,
  parse,
  Problem,
  type Config,
  type Ctx,
} from "./core";

const api = new Hono<Config>();
const invalid = (code: string) => new Problem(409, code);
const scope = (c: Ctx) => {
  const s = c.var.session;
  if (s.role === "viewer") throw new Problem(403, "FORBIDDEN");
  return s;
};
const columns = `b.id,b.actor,b.wallet,b.filename,b.total,b.expected,b.status,b.accepted,b.duplicates,b.created,
 (SELECT min(day) FROM import_rows r WHERE r.workspace=b.workspace AND r.batch=b.id) firstDay,
 (SELECT max(day) FROM import_rows r WHERE r.workspace=b.workspace AND r.batch=b.id) lastDay,
 (SELECT count(*) FROM import_rows r WHERE r.workspace=b.workspace AND r.batch=b.id) received`;
async function find(c: Ctx, batch: string) {
  const s = scope(c);
  const result = await c.env.DB.prepare(
    `SELECT ${columns},b.manifest,w.revision FROM import_batches b JOIN workspaces w ON b.workspace=w.id WHERE b.workspace=? AND b.id=? AND (b.actor=? OR ?='owner')`,
  )
    .bind(s.workspace, batch, s.id, s.role)
    .first<Batch & { manifest: string; revision: number }>();
  if (!result) throw new Problem(404, "NOT_FOUND");
  return result;
}
function sessionGuard(c: Ctx) {
  const s = c.var.session;
  return c.env.DB.prepare(
    `UPDATE workspaces SET revision=CASE WHEN EXISTS(SELECT 1 FROM sessions a JOIN members m ON a.member=m.id WHERE a.digest=? AND a.expires>unixepoch() AND m.id=? AND m.workspace=? AND m.role=? AND m.disabled=0) THEN revision ELSE NULL END WHERE id=?`,
  ).bind(c.var.digest, s.id, s.workspace, s.role, s.workspace);
}
api.get("/imports", async (c) => {
  const s = scope(c);
  const { results } = await c.env.DB.prepare(
    `SELECT ${columns} FROM import_batches b WHERE b.workspace=? AND (b.actor=? OR ?='owner') ORDER BY b.created DESC,b.rowid DESC LIMIT 50`,
  )
    .bind(s.workspace, s.id, s.role)
    .all();
  return ok(c, results);
});
api.post("/imports", async (c) => {
  const s = scope(c),
    v = await body(c, batchInput),
    db = c.env.DB;
  const manifest = JSON.stringify(v.manifest);
  if (
    !(await db
      .prepare(
        "SELECT id FROM wallets WHERE workspace=? AND id=? AND archived=0",
      )
      .bind(s.workspace, v.wallet)
      .first())
  )
    throw new Problem(422, "INVALID_WALLET");
  const unfinished = await db
    .prepare(
      "SELECT id FROM import_batches WHERE workspace=? AND actor=? AND wallet=? AND manifest=? AND total=? AND expected=? AND filename=? AND status='staged' ORDER BY created DESC LIMIT 1",
    )
    .bind(
      s.workspace,
      s.id,
      v.wallet,
      manifest,
      v.total,
      v.expected,
      v.filename,
    )
    .first<string>("id");
  if (
    unfinished &&
    unfinished !== v.id &&
    !(await db
      .prepare("SELECT id FROM import_batches WHERE id=?")
      .bind(v.id)
      .first())
  )
    return ok(c, { id: unfinished });
  await db.batch([
    sessionGuard(c),
    db
      .prepare(
        `INSERT INTO import_batches(id,workspace,actor,wallet,filename,manifest,total,expected,created)
 SELECT ?,?,?,?,?,?,?,?,unixepoch() WHERE EXISTS(SELECT 1 FROM wallets WHERE workspace=? AND id=? AND archived=0) ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        v.id,
        s.workspace,
        s.id,
        v.wallet,
        v.filename,
        manifest,
        v.total,
        v.expected,
        s.workspace,
        v.wallet,
      ),
  ]);
  const existing = await find(c, v.id);
  if (
    existing.manifest !== manifest ||
    existing.actor !== s.id ||
    existing.wallet !== v.wallet ||
    existing.total !== v.total ||
    existing.expected !== v.expected ||
    existing.filename !== v.filename
  )
    throw invalid("KEY_REUSED");
  return ok(c, { id: v.id });
});
api.post("/imports/:id/chunks", async (c) => {
  const s = scope(c),
    b = await find(c, parse(id, c.req.param("id"))),
    v = await body(c, chunk);
  if (b.actor !== s.id || b.status !== "staged") throw invalid("IMPORT_STATE");
  if (
    v.rows.length !== Math.min(chunkSize, b.expected - v.offset) ||
    (await digest(canonicalChunk(v.rows))) !==
      JSON.parse(b.manifest)[v.offset / chunkSize]
  )
    throw invalid("INVALID_CHUNK");
  if (v.rows.some((r) => r.line > b.total || r.day > jakartaDate(new Date())))
    throw new Problem(422, "INVALID_INPUT");
  const earliest = v.rows.map((r) => r.day.slice(0, 7)).sort()[0]!;
  if (
    await c.env.DB.prepare(
      "SELECT 1 FROM financial_periods WHERE workspace=? AND month>=? AND closed=1",
    )
      .bind(s.workspace, earliest)
      .first()
  )
    throw invalid("PERIOD_CLOSED");
  const input = JSON.stringify(
    v.rows.map((r, i) => ({
      ...r,
      id: crypto.randomUUID(),
      position: v.offset + i,
    })),
  );
  // A missing/archived or wrong-kind category yields NULL and aborts the complete chunk.
  const db = c.env.DB;
  await db.batch([
    sessionGuard(c),
    db
      .prepare(
        `INSERT INTO import_rows(id,workspace,batch,position,line,day,amount,kind,category,description,merchant,reference)
 SELECT json_extract(j.value,'$.id'),b.workspace,b.id,json_extract(j.value,'$.position'),json_extract(j.value,'$.line'),json_extract(j.value,'$.day'),CAST(json_extract(j.value,'$.amount') AS INTEGER),json_extract(j.value,'$.kind'),CASE WHEN NOT EXISTS(SELECT 1 FROM financial_periods f WHERE f.workspace=b.workspace AND f.closed=1 AND f.month>=?) THEN cat.id END,json_extract(j.value,'$.description'),json_extract(j.value,'$.merchant'),json_extract(j.value,'$.reference')
 FROM import_batches b JOIN json_each(?) j LEFT JOIN categories cat ON cat.workspace=b.workspace AND cat.id=json_extract(j.value,'$.category') AND cat.kind=json_extract(j.value,'$.kind') AND cat.archived=0
 WHERE b.workspace=? AND b.id=? AND b.status='staged' AND b.actor=? ON CONFLICT(workspace,batch,position) DO NOTHING`,
      )
      .bind(earliest, input, s.workspace, b.id, s.id),
  ]);
  return ok(c, { id: b.id, offset: v.offset });
});

// Match bank references strictly. Equal day, amount, kind and normalized description are warnings.
const checks = `WITH checked AS (
 SELECT r.*,(
 r.reference<>'' AND (
 EXISTS(SELECT 1 FROM transactions t WHERE t.workspace=r.workspace AND t.wallet=b.wallet AND t.status='posted' AND t.reference=r.reference)
 OR EXISTS(SELECT 1 FROM import_rows p WHERE p.workspace=r.workspace AND p.batch=r.batch AND p.reference=r.reference AND p.position<r.position))) AS blocked,
 (EXISTS(SELECT 1 FROM transactions t WHERE t.workspace=r.workspace AND t.wallet=b.wallet AND t.status='posted' AND t.day=r.day AND t.amount=r.amount AND t.kind=r.kind AND lower(trim(t.description))=lower(trim(r.description)))
 OR EXISTS(SELECT 1 FROM import_rows p WHERE p.workspace=r.workspace AND p.batch=r.batch AND p.day=r.day AND p.amount=r.amount AND p.kind=r.kind AND p.position<r.position AND lower(trim(p.description))=lower(trim(r.description)))) AS similar
 FROM import_rows r JOIN import_batches b ON r.workspace=b.workspace AND r.batch=b.id WHERE r.workspace=? AND r.batch=?
 )`;
api.get("/imports/:id", async (c) => {
  const b = await find(c, parse(id, c.req.param("id")));
  if (b.status !== "staged")
    return ok(c, { batch: b, rows: [], revision: b.revision });
  const { results } = await c.env.DB.prepare(
    checks +
      ` SELECT line,day,kind,CAST(amount AS TEXT) amount,category,merchant,reference,description,blocked,(blocked OR similar) AS duplicate FROM checked ORDER BY position`,
  )
    .bind(c.var.session.workspace, b.id)
    .all<ReviewRow>();
  return ok(c, { batch: b, rows: results, revision: b.revision });
});

type Plan = {
  n: number;
  duplicates: number;
  blocked: number;
  warnings: number;
  invalid: number;
  day: string;
  delta: string;
};
async function finalize(c: Ctx, reverse: boolean) {
  const s = scope(c),
    db = c.env.DB,
    w = s.workspace;
  if (reverse) {
    if (s.role !== "owner") throw new Problem(403, "FORBIDDEN");
    fresh(c);
  }
  const batch = parse(id, c.req.param("id")),
    key = parse(id, c.req.header("Idempotency-Key"));
  const input = reverse
    ? { ...(await body(c, batchAction)), exclude: [], acceptDuplicates: false }
    : await body(c, confirmBatch);
  const hash = await digest(JSON.stringify({ batch, reverse, input }));
  const retry = async () => {
    const hit = await db
      .prepare(
        "SELECT digest FROM audit WHERE workspace=? AND actor=? AND operation=?",
      )
      .bind(w, s.id, key)
      .first<string>("digest");
    if (hit && hit !== hash) throw invalid("KEY_REUSED");
    return !!hit;
  };
  if (await retry()) return ok(c, { id: batch });
  try {
    const b = await find(c, batch);
    if (
      b.status !== (reverse ? "posted" : "staged") ||
      b.received !== b.expected
    )
      throw invalid("IMPORT_STATE");
    if (input.revision !== b.revision) throw invalid("STALE_PREVIEW");
    if (
      !reverse &&
      !(await db
        .prepare(
          "SELECT id FROM members WHERE workspace=? AND id=? AND disabled=0 AND role IN ('owner','member')",
        )
        .bind(w, b.actor)
        .first())
    )
      throw invalid("IMPORT_STATE");
    const skipped = JSON.stringify(input.exclude);
    const state = reverse
      ? await db
          .prepare(
            `SELECT count(*) n,min(t.day) day,CAST(sum(CASE WHEN t.kind='income' THEN -t.amount ELSE t.amount END) AS TEXT) delta,
 sum(t.status!='posted' OR t.version!=1 OR EXISTS(SELECT 1 FROM transactions f WHERE f.workspace=t.workspace AND f.related=t.id AND f.status='posted')) invalid
 FROM import_rows r JOIN transactions t ON t.workspace=r.workspace AND t.id=r.id WHERE r.workspace=? AND r.batch=?`,
          )
          .bind(w, batch)
          .first<Plan>()
      : await db
          .prepare(
            checks +
              `, review AS (SELECT r.*, line NOT IN (SELECT value FROM json_each(?)) selected FROM checked r)
 SELECT sum(selected) n,sum(blocked OR similar) duplicates,sum(selected AND blocked) blocked,sum(selected AND similar) warnings,
 sum(selected AND (cat.id IS NULL OR cat.archived<>0 OR cat.kind<>r.kind)) invalid,
 min(CASE WHEN selected THEN r.day END) day,CAST(sum(CASE WHEN NOT selected THEN 0 WHEN r.kind='income' THEN r.amount ELSE -r.amount END) AS TEXT) delta
 FROM review r LEFT JOIN categories cat ON cat.workspace=r.workspace AND cat.id=r.category`,
          )
          .bind(w, batch, skipped)
          .first<Plan>();
    if (!reverse && state?.n !== b.expected - input.exclude.length)
      throw new Problem(422, "INVALID_INPUT");
    if (!state?.n || state.invalid || (reverse && state.n !== b.accepted))
      throw invalid(reverse ? "REVERSAL_BLOCKED" : "INVALID_CATEGORY");
    if (state.blocked) throw invalid("REFERENCE_USED");
    if (state.warnings && !input.acceptDuplicates)
      throw invalid("POSSIBLE_DUPLICATE");
    const month = state.day.slice(0, 7);
    if (
      await db
        .prepare(
          "SELECT 1 FROM financial_periods WHERE workspace=? AND month>=? AND closed=1 LIMIT 1",
        )
        .bind(w, month)
        .first()
    )
      throw invalid("PERIOD_CLOSED");
    const balance = await db
      .prepare(
        `SELECT CAST(coalesce(sum(delta),0) AS TEXT) balance FROM movements WHERE workspace=? AND wallet=?`,
      )
      .bind(w, b.wallet)
      .first<string>("balance");
    const delta = BigInt(state.delta),
      ending = BigInt(balance!) + delta;
    if (ending > 9223372036854775807n || ending < -9223372036854775808n)
      throw invalid("LIMIT");
    if (delta < 0n && ending < 0n && (!input.confirmOverdraft || !input.notes))
      throw invalid("OVERDRAFT");
    const change = reverse
      ? db
          .prepare(
            `UPDATE transactions SET status='voided',version=version+1 WHERE workspace=? AND status='posted' AND id IN (SELECT id FROM import_rows WHERE workspace=? AND batch=?)`,
          )
          .bind(w, w, batch)
      : db
          .prepare(
            `INSERT INTO transactions(id,workspace,kind,amount,day,wallet,category,member,creator,created,source,description,merchant,reference)
 SELECT r.id,r.workspace,r.kind,r.amount,r.day,?,r.category,?,?,unixepoch(),'csv',r.description,r.merchant,r.reference FROM import_rows r WHERE r.workspace=? AND r.batch=? AND r.line NOT IN (SELECT value FROM json_each(?))`,
          )
          .bind(b.wallet, b.actor, b.actor, w, batch, skipped);
    // Fail closed on stale preflight, revoked access or an unexpected affected-row count.
    await db.batch([
      db
        .prepare(
          `UPDATE workspaces SET revision=revision+1 WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM wallets WHERE workspace=? AND id=? AND archived=0) AND NOT EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND month>=? AND closed=1)`,
        )
        .bind(w, b.revision, w, b.wallet, w, month),
      db
        .prepare(
          `UPDATE import_batches SET status=CASE WHEN changes()=1 AND status=? THEN ? ELSE NULL END,accepted=?,duplicates=? WHERE workspace=? AND id=?`,
        )
        .bind(
          b.status,
          reverse ? "reversed" : "posted",
          state.n,
          reverse ? b.duplicates : state.duplicates,
          w,
          batch,
        ),
      change,
      db
        .prepare(
          `INSERT INTO audit(id,workspace,actor,action,resource,created,request_id,operation,digest,after) VALUES(?,?,(SELECT m.id FROM members m JOIN sessions a ON a.member=m.id WHERE m.workspace=? AND m.id=? AND m.role=? AND m.disabled=0 AND a.expires>unixepoch() AND a.digest=? AND (?=0 OR a.created>=unixepoch()-300) AND changes()=?),?,?,unixepoch(),?,?,?,?)`,
        )
        .bind(
          crypto.randomUUID(),
          w,
          w,
          s.id,
          s.role,
          c.var.digest,
          Number(reverse),
          state.n,
          reverse ? "import-reverse" : "import-confirm",
          batch,
          c.var.requestId,
          key,
          hash,
          JSON.stringify({
            count: state.n,
            reason: input.notes,
            duplicates: state.duplicates,
          }),
        ),
    ]);
    return ok(c, { id: batch });
  } catch (e) {
    if (await retry()) return ok(c, { id: batch });
    throw e;
  }
}
api.post("/imports/:id/confirm", (c) => finalize(c, false));
api.post("/imports/:id/reverse", (c) => finalize(c, true));
export default api;
