import { Hono } from "hono";
import {
  analyticInput,
  filters,
  prior,
  shift,
  summary,
  type Point,
} from "@msf/shared";
import { body, ok, parse, fresh, Problem, type Config } from "./core";
import { search } from "./reports";

import { grouping, eligible } from "./dimensions";
const income = "CASE WHEN t.kind='income' THEN t.amount ELSE 0 END";
const expenses =
  "CASE WHEN t.kind IN ('expense','fee') THEN t.amount WHEN t.kind='refund' THEN -t.amount ELSE 0 END";
const sums = `CAST(coalesce(sum(${income}),0) AS TEXT) income,CAST(coalesce(sum(${expenses}),0) AS TEXT) expenses`;
const api = new Hono<Config>();
type Daily = { day: string; income: string; expenses: string; opening: string };
api.get("/analytics", async (c) => {
  const q = parse(analyticInput, c.req.query()),
    { from, to, interval, dimension, metric } = q;
  const db = c.env.DB,
    w = c.var.session.workspace,
    prev = prior(from, to);
  const value =
    metric === "income"
      ? income
      : metric === "expenses"
        ? expenses
        : "(" + income + ")-(" + expenses + ")";
  const [days, groups, before, previous] = await db.batch<
    Record<string, string>
  >([
    db
      .prepare(
        `SELECT t.day,${sums},CAST(sum(CASE WHEN t.kind='opening' THEN amount ELSE 0 END) AS TEXT) opening FROM transactions t WHERE workspace=? AND status='posted' AND day BETWEEN ? AND ? GROUP BY day ORDER BY day`,
      )
      .bind(w, from, to),
    db
      .prepare(
        `SELECT ${grouping[dimension]} AS key,CAST(sum(${value}) AS TEXT) amount FROM transactions t WHERE t.workspace=? AND t.status='posted' AND t.day BETWEEN ? AND ? AND ${eligible[metric]} GROUP BY 1 ORDER BY sum(${value}) DESC,1 LIMIT 301`,
      )
      .bind(w, from, to),
    db
      .prepare(
        "SELECT CAST(coalesce(sum(delta),0) AS TEXT) AS balance FROM movements WHERE workspace=? AND day<?",
      )
      .bind(w, from),
    db
      .prepare(
        `SELECT ${sums} FROM transactions t WHERE workspace=? AND status='posted' AND day BETWEEN ? AND ?`,
      )
      .bind(w, prev.from, prev.to),
  ]);
  if (groups!.results.length > 300) throw new Problem(422, "NARROW_PERIOD");
  const byDay = new Map((days!.results as Daily[]).map((d) => [d.day, d]));
  let balance = BigInt(String(before!.results[0]!.balance)),
    received = 0n,
    spent = 0n,
    count = 0n,
    monthly = 0n,
    inc = 0n,
    exp = 0n,
    start = from;
  const points: Point[] = [];
  for (let day = from; day <= to; day = shift(day, 1)) {
    const d = byDay.get(day),
      a = BigInt(d?.income ?? 0),
      b = BigInt(d?.expenses ?? 0);
    received += a;
    spent += b;
    balance += a - b + BigInt(d?.opening ?? 0);
    count++;
    if (day === from || day.endsWith("-01")) monthly++;
    inc += a;
    exp += b;
    const next = shift(day, 1);
    if (
      day === to ||
      interval === "day" ||
      (interval === "week" && new Date(day).getUTCDay() === 0) ||
      (interval === "month" && next.endsWith("-01")) ||
      (interval === "year" && next.endsWith("-01-01"))
    ) {
      points.push({
        ...summary(String(inc), String(exp)),
        start,
        end: day,
        balance: String(balance),
      });
      inc = 0n;
      exp = 0n;
      start = next;
    }
  }
  const avg = (n: bigint) =>
    String((spent + (spent < 0n ? -1n : 1n) * (n / 2n)) / n);
  const was = previous!.results[0]!;
  return ok(c, {
    points,
    groups: groups!.results,
    current: summary(String(received), String(spent)),
    previous: summary(String(was.income), String(was.expenses)),
    previousFrom: prev.from,
    previousTo: prev.to,
    daily: avg(count),
    monthly: avg(monthly),
  });
});

api.post("/transactions/export", async (c) => {
  const s = c.var.session;
  if (s.role !== "owner") throw new Problem(403, "FORBIDDEN");
  fresh(c);
  const input = await body(c, filters),
    db = c.env.DB;
  const revision = () =>
    db
      .prepare("SELECT revision FROM workspaces WHERE id=?")
      .bind(s.workspace)
      .first<number>("revision");
  const start = await revision();
  if (input.cursor && c.req.header("X-Revision") !== String(start))
    throw new Problem(409, "STALE");
  const result = await search(c, { ...input, limit: 100 });
  if (start === null) throw new Problem(409, "STALE");
  const guard = db
    .prepare(
      "SELECT w.revision FROM workspaces w JOIN members m ON m.workspace=w.id JOIN sessions a ON a.member=m.id WHERE w.id=? AND m.id=? AND m.disabled=0 AND m.role='owner' AND a.digest=? AND a.expires>unixepoch() AND a.created>=unixepoch()-300",
    )
    .bind(s.workspace, s.id, c.var.digest);
  const statements = [];
  if (!input.cursor)
    statements.push(
      db
        .prepare(
          `INSERT INTO audit(id,workspace,actor,action,resource,created,request_id) SELECT ?,?,m.id,'export',?,unixepoch(),? FROM members m JOIN sessions a ON a.member=m.id JOIN workspaces w ON w.id=m.workspace WHERE m.id=? AND m.workspace=? AND m.role='owner' AND m.disabled=0 AND a.digest=? AND a.created>=unixepoch()-300 AND a.expires>unixepoch() AND w.revision=?`,
        )
        .bind(
          crypto.randomUUID(),
          s.workspace,
          s.workspace,
          c.var.requestId,
          s.id,
          s.workspace,
          c.var.digest,
          start,
        ),
    );
  const batch = await db.batch<{ revision: number }>([...statements, guard]);
  if (
    batch.at(-1)?.results[0]?.revision !== start ||
    (!input.cursor && batch[0]?.meta.changes !== 1)
  )
    throw new Problem(409, "STALE");
  return ok(c, { ...result, revision: start });
});
export default api;
