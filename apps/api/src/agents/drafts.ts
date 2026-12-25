import { Hono } from "hono";
import { id, jakartaDate } from "@msf/shared";
import {
  draft,
  draftBatch,
  reviewCommand,
  toPosting,
  type Draft,
  type ReviewItem,
} from "@msf/shared/agent";
import {
  body,
  denied,
  digest,
  ok,
  parse,
  Problem,
  type Config,
  type Ctx,
} from "../core";
import { checkWalletChanges, insert } from "../ledger";
import {
  conflict,
  humanWrite,
  stale,
  touch,
  forbidden,
  type Principal,
} from "./credentials";

type Proposed = { id: string; input: Draft };
// Derive warnings on fresh data. A different description cannot hide a same-day match.
async function inspect(c: Ctx, w: string, rows: Proposed[]) {
  const records = rows.map((r) => ({ id: r.id, ...toPosting(r.input) }));
  const today = jakartaDate(new Date());
  if (records.some((r) => r.day > today)) throw new Problem(422, "FUTURE_DATE");
  const { results } = await c.env.DB.prepare(
    `WITH proposed AS (
 SELECT json_extract(value,'$.id') id,json_extract(value,'$.wallet') wallet,json_extract(value,'$.destination') destination,
 json_extract(value,'$.category') category,json_extract(value,'$.day') day,json_extract(value,'$.kind') kind,CAST(json_extract(value,'$.amount') AS INTEGER) amount FROM json_each(?))
 SELECT p.id,
 EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND closed=1 AND month>=substr(p.day,1,7)) locked,
 EXISTS(SELECT 1 FROM wallets WHERE workspace=? AND archived=0 AND id=p.wallet)
 AND (p.destination IS NULL OR EXISTS(SELECT 1 FROM wallets WHERE workspace=? AND archived=0 AND id=p.destination)) wallets,
 (p.category IS NULL OR EXISTS(SELECT 1 FROM categories WHERE workspace=? AND archived=0 AND id=p.category AND kind=p.kind)) category,
 (EXISTS(SELECT 1 FROM proposed b WHERE b.id<>p.id AND b.day=p.day AND b.wallet=p.wallet AND b.kind=p.kind AND b.amount=p.amount)
 OR EXISTS(SELECT 1 FROM transactions t WHERE t.workspace=? AND t.wallet=p.wallet AND t.status='posted' AND t.day=p.day AND t.kind=p.kind AND t.amount=p.amount)
 OR EXISTS(SELECT 1 FROM agent_drafts d WHERE d.workspace=? AND d.status='draft' AND d.day=p.day AND d.id<>p.id AND json_extract(d.input,'$.walletId')=p.wallet AND json_extract(d.input,'$.kind')=p.kind AND CAST(json_extract(d.input,'$.amountIdr') AS INTEGER)=p.amount)) duplicate
 FROM proposed p`,
  )
    .bind(JSON.stringify(records), w, w, w, w, w, w)
    .all<{
      id: string;
      locked: number;
      wallets: number;
      category: number;
      duplicate: number;
    }>();
  if (results.length !== rows.length) throw stale();
  return new Map(
    results.map((v) => [
      v.id,
      [
        ...(v.locked ? ["PERIOD_CLOSED"] : []),
        ...(!v.wallets ? ["INVALID_WALLET"] : []),
        ...(!v.category ? ["INVALID_CATEGORY"] : []),
        ...(v.duplicate ? ["POSSIBLE_DUPLICATE"] : []),
      ],
    ]),
  );
}
function validate(warnings: string[], accepted = false) {
  for (const code of warnings) {
    if (code === "POSSIBLE_DUPLICATE" && accepted) continue;
    throw new Problem(code.startsWith("INVALID") ? 422 : 409, code);
  }
}
export async function submit(c: Ctx, a: Principal, batch: boolean) {
  const key = parse(id, c.req.header("Idempotency-Key")),
    db = c.env.DB,
    w = a.workspace;
  const inputs = batch
    ? (await body(c, draftBatch)).items
    : [await body(c, draft)];
  const hash = await digest(JSON.stringify([batch, inputs]));
  async function replay() {
    const stored = await db
      .prepare(
        "SELECT digest,response FROM agent_requests WHERE workspace=? AND agent=? AND operation=?",
      )
      .bind(w, a.id, key)
      .first<{ digest: string; response: string }>();
    if (!stored) return;
    await touch(c, a);
    if (stored.digest !== hash) throw conflict("KEY_REUSED");
    return ok(c, JSON.parse(stored.response), 201);
  }
  const existing = await replay();
  if (existing) return existing;
  try {
    const state = await db
      .prepare(
        "SELECT revision,(SELECT count(*) FROM agent_drafts WHERE workspace=? AND status='draft') pending FROM workspaces WHERE id=?",
      )
      .bind(w, w)
      .first<{ revision: number; pending: number }>();
    if (!state) throw denied();
    if (state.pending + inputs.length > 100) throw conflict("QUEUE_FULL");
    const rows = inputs.map((input) => ({ id: crypto.randomUUID(), input }));
    const checks = await inspect(c, w, rows);
    const items = rows.map((row) => {
      const warnings = checks.get(row.id)!;
      validate(warnings, true);
      // Never let a write-only credential probe the family's posted amounts.
      return { id: row.id, status: "draft", warnings: ["REVIEW_REQUIRED"] };
    });
    const response = batch ? { items } : items[0];
    const earliest = inputs.map((v) => v.effectiveDate.slice(0, 7)).sort()[0]!;
    await db.batch([
      db
        .prepare(
          "UPDATE workspaces SET revision=revision+1 WHERE id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND closed=1 AND month>=?)",
        )
        .bind(w, state.revision, w, earliest),
      db
        .prepare(
          `INSERT INTO agent_requests(id,workspace,agent,generation,operation,digest,response,created) VALUES(?,?,(SELECT id FROM agent_keys WHERE workspace=? AND id=? AND revoked IS NULL AND generation=? AND expires>unixepoch() AND changes()=1),?,?,?,?,unixepoch())`,
        )
        .bind(
          c.var.requestId,
          w,
          w,
          a.id,
          a.generation,
          a.generation,
          key,
          hash,
          JSON.stringify(response),
        ),
      db
        .prepare(
          `INSERT INTO agent_drafts(id,workspace,agent,operation,day,input,original,created) SELECT json_extract(value,'$.id'),?,?,?,json_extract(value,'$.input.effectiveDate'),json_extract(value,'$.input'),json_extract(value,'$.input'),unixepoch() FROM json_each(?)`,
        )
        .bind(w, a.id, key, JSON.stringify(rows)),
      db
        .prepare(
          "UPDATE agent_keys SET last_used=unixepoch() WHERE workspace=? AND id=?",
        )
        .bind(w, a.id),
    ]);
    return ok(c, response, 201);
  } catch (e) {
    const hit = await replay();
    if (hit) return hit;
    if (
      e instanceof Error &&
      /constraint failed: agent_requests.agent/i.test(e.message)
    )
      throw stale();
    throw e;
  }
}
const api = new Hono<Config>();
async function queue(c: Ctx) {
  const w = c.var.session.workspace,
    db = c.env.DB;
  const [meta, rows] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT revision FROM workspaces WHERE id=?").bind(w),
    db
      .prepare(
        `SELECT d.id,d.agent,k.name,d.version,d.input,d.created,(k.revoked IS NULL AND k.expires>unixepoch()) active FROM agent_drafts d JOIN agent_keys k ON k.workspace=d.workspace AND k.id=d.agent WHERE d.workspace=? AND d.status='draft' ORDER BY d.day,d.created,d.id LIMIT 100`,
      )
      .bind(w),
  ]);
  const revision = Number(meta!.results[0]!.revision);
  const items = (
    rows!.results as (Omit<ReviewItem, "input" | "warnings"> & {
      input: string;
    })[]
  ).map((r) => ({ ...r, input: parse(draft, JSON.parse(r.input)) }));
  return { revision, items };
}
api.get("/reviews", async (c) => {
  if (c.var.session.role === "viewer") throw forbidden();
  const { revision, items } = await queue(c);
  const warnings = await inspect(c, c.var.session.workspace, items);
  return ok(c, {
    revision,
    items: items.map((r) => ({ ...r, warnings: warnings.get(r.id)! })),
  });
});
api.post("/reviews", async (c) => {
  const v = await body(c, reviewCommand),
    s = c.var.session,
    w = s.workspace,
    db = c.env.DB;
  return humanWrite(c, "review-" + v.action, v, async () => {
    const { revision, items } = await queue(c);
    if (v.revision !== revision) throw stale();
    const refs = v.action === "edit" ? [v] : v.items;
    const rows = refs.map((ref) => {
      const row = items.find((r) => r.id === ref.id);
      if (!row || ref.version !== row.version) throw stale();
      return row;
    });
    const writes: D1PreparedStatement[] = [];
    const guard = { sql: "", args: [] as (string | number)[] };
    if (v.action !== "reject") {
      if (rows.some((r) => !r.active)) throw conflict("INACTIVE_AGENT");
      const proposed =
        v.action === "edit" ? [{ id: v.id, input: v.input }] : rows;
      const checks = await inspect(c, w, proposed);
      for (const [key, warnings] of checks)
        validate(warnings, v.action === "edit" || v.duplicates.includes(key));
      const earliest = [...rows, ...proposed]
        .map((r) => r.input.effectiveDate.slice(0, 7))
        .sort()[0]!;
      guard.sql = `AND NOT EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND closed=1 AND month>=?)
 AND NOT EXISTS(SELECT 1 FROM agent_keys WHERE workspace=? AND id IN (SELECT value FROM json_each(?)) AND (revoked IS NOT NULL OR expires<=unixepoch()))`;
      guard.args = [w, earliest, w, JSON.stringify(rows.map((r) => r.agent))];
    }
    if (v.action === "edit") {
      writes.push(
        db
          .prepare(
            "UPDATE agent_drafts SET input=?,day=?,version=version+1 WHERE workspace=? AND id=? AND status='draft' AND version=?",
          )
          .bind(
            JSON.stringify(v.input),
            v.input.effectiveDate,
            w,
            v.id,
            v.version,
          ),
      );
    } else {
      if (v.action === "approve") {
        const posts = rows.map((r) => ({
          ...toPosting(r.input),
          member: s.id,
          notes: v.notes,
        }));
        await checkWalletChanges(c, undefined, posts, v);
        posts.forEach((post, i) =>
          writes.push(...insert(c, rows[i]!.id, post, undefined, "agent")),
        );
      }
      const approved = v.action === "approve";
      writes.push(
        db
          .prepare(
            `UPDATE agent_drafts SET status=?,reviewer=?,reviewed=unixepoch(),version=version+1,posted=CASE WHEN ? THEN id ELSE NULL END WHERE workspace=? AND status='draft' AND id IN (SELECT value FROM json_each(?))`,
          )
          .bind(
            approved ? "approved" : "rejected",
            s.id,
            Number(approved),
            w,
            JSON.stringify(rows.map((r) => r.id)),
          ),
      );
    }
    return { resource: rows[0]!.id, revision, writes, guard, before: rows };
  });
});
export default api;
