import { Hono } from "hono";
import { id, jakartaDate, version } from "@msf/shared";
import {
  month,
  bounds,
  planCommand,
  envelopes,
  reconciled,
  type Command,
  type Monthly,
  type Envelope,
} from "@msf/shared/planning";
import {
  body,
  parse,
  digest,
  ok,
  Problem,
  fresh,
  type Ctx,
  type Config,
} from "../core";
import { report, unresolved } from "./report";
const api = new Hono<Config>();
const conflict = (error: string) => new Problem(409, error);
const forbidden = () => new Problem(403, "FORBIDDEN");
const missing = () => new Problem(404, "NOT_FOUND");
api.get("/planning", async (c) =>
  ok(c, await report(c, parse(month, c.req.query("month")))),
);
api.get("/goals/:id/entries", async (c) => {
  const goal = parse(id, c.req.param("id")),
    w = c.var.session.workspace;
  const cursor = c.req.query("before");
  const before = cursor
    ? await c.env.DB.prepare(
        "SELECT rowid AS n FROM goal_entries WHERE workspace=? AND goal=? AND id=?",
      )
        .bind(w, goal, parse(id, cursor))
        .first<number>("n")
    : Number.MAX_SAFE_INTEGER;
  if (!before) throw missing();
  const { results } = await c.env.DB.prepare(
    `SELECT id,day,CAST(delta AS TEXT) delta,actor,transfer,note FROM goal_entries WHERE workspace=? AND goal=? AND rowid<? ORDER BY rowid DESC LIMIT 26`,
  )
    .bind(w, goal, before)
    .all<{ id: string }>();
  return ok(c, {
    items: results.slice(0, 25),
    next: results.length > 25 ? results[24]!.id : null,
  });
});
api.get("/planning/history", async (c) => {
  const m = parse(month, c.req.query("month")),
    w = c.var.session.workspace;
  const { results } = await c.env.DB.prepare(
    "SELECT revision,actor,created FROM close_snapshots WHERE workspace=? AND month=? ORDER BY revision DESC LIMIT 25",
  )
    .bind(w, m)
    .all();
  return ok(c, results);
});
api.get("/planning/history/:version", async (c) => {
  const m = parse(month, c.req.query("month")),
    w = c.var.session.workspace,
    v = parse(version, Number(c.req.param("version")));
  const item = await c.env.DB.prepare(
    "SELECT report,actor,created FROM close_snapshots WHERE workspace=? AND month=? AND revision=?",
  )
    .bind(w, m, v)
    .first<{ report: string; actor: string; created: number }>();
  if (!item) throw missing();
  return ok(c, {
    ...JSON.parse(item.report),
    closed: true,
    version: v,
    closedAt: item.created,
    closedBy: item.actor,
  });
});

async function prepare(c: Ctx, v: Command, view: Monthly, resource: string) {
  const s = c.var.session,
    w = s.workspace,
    m = v.month,
    db = c.env.DB;
  const { from, to, previous } = bounds(m),
    today = jakartaDate(new Date()),
    current = today.slice(0, 7);
  const sql = (query: string, ...params: (number | string | null)[]) =>
    db.prepare(query).bind(...params);
  const statements: D1PreparedStatement[] = [];
  if (v.action === "reopen") {
    if (!view.closed || view.lockedBy !== m) throw conflict("REOPEN_ORDER");
    statements.push(
      sql(
        "UPDATE financial_periods SET closed=0 WHERE workspace=? AND month=? AND closed=1",
        w,
        m,
      ),
    );
    return statements;
  }
  if (view.lockedBy) throw conflict("PERIOD_CLOSED");
  if (m > current && v.action !== "budget" && v.action !== "copy")
    throw conflict("FUTURE_DATE");
  switch (v.action) {
    case "budget":
    case "copy": {
      let items: Envelope[], overall: string | null;
      if (v.action === "budget") {
        items = v.items;
        overall = v.overall;
      } else {
        const prev = await report(c, previous);
        if (!prev.hasBudget) throw conflict("NO_BUDGET");
        items = prev.groups.flatMap((g) =>
          g.amount === null ? [] : [{ category: g.category, amount: g.amount }],
        );
        overall = prev.overall;
      }
      if (envelopes(items, view.groups) === null)
        throw conflict("INVALID_BUDGET");
      statements.push(
        sql(
          `INSERT INTO budget_months(workspace,month,overall) VALUES(?,?,CAST(? AS INTEGER)) ON CONFLICT(workspace,month) DO UPDATE SET overall=excluded.overall`,
          w,
          m,
          overall,
        ),
        sql("DELETE FROM budget_items WHERE workspace=? AND month=?", w, m),
        sql(
          `INSERT INTO budget_items(workspace,month,category,amount) SELECT ?,?,json_extract(value,'$.category'),CAST(json_extract(value,'$.amount') AS INTEGER) FROM json_each(?)`,
          w,
          m,
          JSON.stringify(items),
        ),
      );
      break;
    }
    case "goal": {
      if (
        v.due < from ||
        view.goals.length >= 50 ||
        (await sql(
          "SELECT 1 FROM savings_goals WHERE workspace=? LIMIT 1 OFFSET 49",
          w,
        ).first())
      )
        throw conflict("GOAL_LIMIT");
      if (
        v.wallet &&
        !(await sql(
          "SELECT 1 FROM wallets WHERE workspace=? AND id=? AND archived=0",
          w,
          v.wallet,
        ).first())
      )
        throw conflict("INVALID_WALLET");
      statements.push(
        sql(
          "INSERT INTO savings_goals(id,workspace,name,description,start,due,target,monthly,wallet) VALUES(?,?,?,?,?,?,CAST(? AS INTEGER),CAST(? AS INTEGER),?)",
          resource,
          w,
          v.name,
          v.description,
          from,
          v.due,
          v.target,
          v.monthly,
          v.wallet,
        ),
      );
      break;
    }
    case "pause": {
      const goal = view.goals.find((g) => g.id === v.goal);
      if (m !== current || !goal) throw missing();
      if (
        !v.paused &&
        goal.wallet &&
        !(await sql(
          "SELECT 1 FROM wallets WHERE workspace=? AND id=? AND archived=0",
          w,
          goal.wallet,
        ).first())
      )
        throw conflict("INVALID_WALLET");
      statements.push(
        sql(
          "UPDATE savings_goals SET paused=? WHERE workspace=? AND id=?",
          Number(v.paused),
          w,
          v.goal,
        ),
      );
      break;
    }
    case "allocate": {
      const goal = view.goals.find((g) => g.id === v.goal);
      if (!goal) throw missing();
      if (v.day > today || v.day < from || v.day > to)
        throw new Problem(422, "INVALID_INPUT");
      if (goal.paused && !v.release) throw conflict("PAUSED");
      if (v.transfer) {
        if (
          v.release ||
          !goal.wallet ||
          !(await sql(
            `SELECT 1 FROM transactions t WHERE t.id=? AND t.workspace=? AND t.kind='transfer' AND t.status='posted' AND (?='owner' OR t.creator=?) AND t.destination=? AND t.amount=CAST(? AS INTEGER) AND t.day=? AND NOT EXISTS(SELECT 1 FROM goal_entries e WHERE e.workspace=t.workspace AND e.transfer=t.id)`,
            v.transfer,
            w,
            s.role,
            s.id,
            goal.wallet,
            v.amount,
            v.day,
          ).first())
        )
          throw conflict("INVALID_TRANSFER");
      }
      if (v.release) {
        // Check the whole suffix, so a backdated release cannot invalidate a later withdrawal.
        const minimum = await sql(
          `WITH flow AS (SELECT day,sum(delta) delta FROM goal_entries WHERE workspace=? AND goal=? GROUP BY day UNION ALL SELECT ?,0),
 daily AS (SELECT day,sum(sum(delta)) OVER(ORDER BY day) running FROM flow GROUP BY day)
 SELECT CAST(min(running) AS TEXT) AS n FROM daily WHERE day>=?`,
          w,
          v.goal,
          v.day,
          v.day,
        ).first<string>("n");
        if (minimum === null || BigInt(minimum) < BigInt(v.amount))
          throw conflict("INSUFFICIENT_GOAL");
      }
      statements.push(
        sql(
          `INSERT INTO goal_entries(id,workspace,goal,day,delta,actor,transfer,note,created) VALUES(?,?,?,?,CAST(? AS INTEGER),?,?,?,unixepoch())`,
          resource,
          w,
          v.goal,
          v.day,
          (v.release ? "-" : "") + v.amount,
          s.id,
          v.transfer,
          v.note,
        ),
      );
      break;
    }
    case "note":
      if (view.notes.length >= 100) throw conflict("LIMIT");
      statements.push(
        sql(
          "INSERT INTO review_notes(id,workspace,month,actor,message,created) VALUES(?,?,?,?,?,unixepoch())",
          resource,
          w,
          m,
          s.id,
          v.message,
        ),
      );
      break;
    case "reconcile": {
      const wallet = view.wallets.find((a) => a.id === v.wallet);
      if (!wallet) throw missing();
      statements.push(
        sql(
          `INSERT INTO reconciliations(workspace,month,wallet,observed,expected,actor,created) VALUES(?,?,?,CAST(? AS INTEGER),CAST(? AS INTEGER),?,unixepoch())
 ON CONFLICT(workspace,month,wallet) DO UPDATE SET observed=excluded.observed,expected=excluded.expected,actor=excluded.actor,created=excluded.created`,
          w,
          m,
          v.wallet,
          v.observed,
          wallet.balance,
          s.id,
        ),
      );
      break;
    }
    case "discard": {
      const batch = view.imports.find((b) => b.id === v.batch);
      if (!batch) throw forbidden();
      if (batch.actor !== s.id && s.role !== "owner") throw forbidden();
      statements.push(
        sql(
          "DELETE FROM import_rows WHERE workspace=? AND batch=? AND EXISTS(SELECT 1 FROM import_batches WHERE workspace=? AND id=? AND status='staged')",
          w,
          v.batch,
          w,
          v.batch,
        ),
        sql(
          "DELETE FROM import_batches WHERE workspace=? AND id=? AND status='staged'",
          w,
          v.batch,
        ),
      );
      break;
    }
    case "close": {
      if (m >= current) throw conflict("NOT_ENDED");
      if (view.earlier) throw conflict("RECLOSE_ORDER");
      if (view.pending || view.importCount) throw conflict("PENDING_REVIEW");
      if (!view.notes.length || !view.wallets.every(reconciled))
        throw conflict("INCOMPLETE_REVIEW");
      statements.push(
        sql(
          `INSERT INTO financial_periods(workspace,month,closed) VALUES(?,?,1) ON CONFLICT(workspace,month) DO UPDATE SET closed=1`,
          w,
          m,
        ),
        sql(
          "INSERT INTO close_snapshots(workspace,month,revision,actor,created,report) VALUES(?,?,?,?,unixepoch(),?)",
          w,
          m,
          v.revision + 1,
          s.id,
          JSON.stringify(view),
        ),
      );
      break;
    }
  }
  return statements;
}
api.post("/planning", async (c) => {
  const s = c.var.session,
    w = s.workspace,
    db = c.env.DB,
    v = await body(c, planCommand);
  const restricted = [
    "budget",
    "copy",
    "goal",
    "pause",
    "close",
    "reopen",
  ].includes(v.action);
  if (s.role === "viewer" || (restricted && s.role !== "owner"))
    throw forbidden();
  const privileged = v.action === "close" || v.action === "reopen";
  if (privileged) fresh(c);
  const key = parse(id, c.req.header("Idempotency-Key")),
    hash = await digest(JSON.stringify(["planning", v]));
  async function replay() {
    const existing = await db
      .prepare(
        "SELECT digest,resource FROM audit WHERE workspace=? AND actor=? AND operation=?",
      )
      .bind(w, s.id, key)
      .first<{ digest: string; resource: string }>();
    if (!existing) return;
    if (existing.digest !== hash) throw conflict("KEY_REUSED");
    return ok(c, { id: existing.resource });
  }
  const prior = await replay();
  if (prior) return prior;
  try {
    const view = await report(c, v.month);
    if (view.revision !== v.revision) throw new Problem(412, "STALE");
    const resource = crypto.randomUUID();
    const writes = await prepare(c, v, view, resource);
    const { to } = bounds(v.month);
    const guard =
      v.action === "reopen"
        ? "NOT EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND month>? AND closed=1)"
        : "NOT EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND month>=? AND closed=1)";
    const clean =
      v.action === "close"
        ? " AND NOT EXISTS(" +
          unresolved +
          ") AND NOT EXISTS(SELECT 1 FROM transactions WHERE workspace=? AND status IN ('draft','pending_review') AND day<=?) AND NOT EXISTS(SELECT 1 FROM agent_drafts WHERE workspace=? AND status='draft' AND day<=?)"
        : "";
    await db.batch([
      db
        .prepare(
          "UPDATE workspaces SET revision=revision+1 WHERE id=? AND revision=? AND " +
            guard +
            clean,
        )
        .bind(
          w,
          v.revision,
          w,
          v.month,
          ...(clean ? [w, to, w, to, w, to] : []),
        ),
      db
        .prepare(
          `INSERT INTO audit(id,workspace,actor,action,resource,created,request_id,operation,digest,after)
 VALUES(?,?,(SELECT m.id FROM members m JOIN sessions a ON m.id=a.member WHERE m.workspace=? AND m.id=? AND m.role=? AND m.disabled=0 AND a.digest=? AND a.expires>unixepoch() AND (?=0 OR a.created>=unixepoch()-300) AND changes()=1),?,?,unixepoch(),?,?,?,?)`,
        )
        .bind(
          crypto.randomUUID(),
          w,
          w,
          s.id,
          s.role,
          c.var.digest,
          Number(privileged),
          "planning-" + v.action,
          resource,
          c.var.requestId,
          key,
          hash,
          JSON.stringify(v),
        ),
      ...writes,
    ]);
    return ok(c, { id: resource });
  } catch (e) {
    const hit = await replay();
    if (hit) return hit;
    if (e instanceof Error && /constraint failed: audit.actor/i.test(e.message))
      throw new Problem(412, "STALE");
    throw e;
  }
});
export default api;
