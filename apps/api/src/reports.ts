import { grouping, eligible } from "./dimensions";
import { z } from "zod";
import {
  civil,
  filters,
  id,
  jakartaDate,
  prior,
  range,
  summary,
  type Page,
  type Transaction,
} from "@msf/shared";
import { parse, Problem, type Ctx } from "./core";

// SQL returns monetary values as text before they pass the D1 JS boundary.
export const projection = `t.id,t.kind,CAST(t.amount AS TEXT) amount,t.day,t.wallet,t.destination,t.category,
 t.member,t.creator,t.created,t.source,t.status,t.version,t.description,t.merchant,t.notes,t.tags,t.reference,
 t.classification,t.recurrence,t.related,t.replaces,
 COALESCE(CAST((SELECT amount FROM transactions f WHERE f.workspace=t.workspace AND f.related=t.id AND f.kind='fee') AS TEXT),'0') fee`;

export async function findRecord(c: Ctx, record: string) {
  const result = await c.env.DB.prepare(
    `SELECT ${projection} FROM transactions t WHERE t.workspace=? AND t.id=? AND t.status IN ('posted','voided')`,
  )
    .bind(c.var.session.workspace, record)
    .first<Transaction>();
  if (!result) throw new Problem(404, "NOT_FOUND");
  return result;
}

export async function history(c: Ctx, record: string) {
  const current = await findRecord(c, record);
  const w = c.var.session.workspace;
  if (
    c.var.session.role === "viewer" ||
    (c.var.session.role !== "owner" && current.creator !== c.var.session.id)
  )
    throw new Problem(403, "FORBIDDEN");
  // Follow the correction chain in both directions, bounded even for malformed data.
  const [versions, events] = await c.env.DB.batch([
    c.env.DB.prepare(
      `WITH RECURSIVE chain(id) AS (
 SELECT ? UNION SELECT t.replaces FROM transactions t JOIN chain ON t.id=chain.id WHERE t.workspace=? AND t.replaces IS NOT NULL
 UNION SELECT t.id FROM transactions t JOIN chain ON t.replaces=chain.id WHERE t.workspace=? LIMIT 100)
 SELECT ${projection} FROM transactions t JOIN chain ON t.id=chain.id WHERE t.workspace=? ORDER BY t.created DESC,t.rowid DESC`,
    ).bind(record, w, w, w),
    c.env.DB.prepare(
      `SELECT action,actor,created,resource FROM audit WHERE workspace=? AND (resource=? OR resource=? OR resource IN (SELECT batch FROM import_rows WHERE workspace=? AND id=?)) ORDER BY created DESC,rowid DESC LIMIT 100`,
    ).bind(
      w,
      record,
      current.kind === "opening"
        ? current.wallet
        : current.kind === "fee"
          ? current.related
          : record,
      w,
      record,
    ),
  ]);
  return { versions: versions!.results, events: events!.results };
}
const cursor = z.tuple([civil, z.string().regex(/^\d{1,13}$/), id]);
export async function search(
  c: Ctx,
  input: unknown,
  workspace = c.var.session.workspace,
): Promise<Page> {
  const q = parse(filters, input);
  const tests = ["t.workspace=?", "t.day>=?", "t.day<=?"];
  const args: (string | number)[] = [workspace, q.from, q.to];
  if (q.status === "all") tests.push("t.status IN ('posted','voided')");
  else {
    tests.push("t.status=?");
    args.push(q.status);
  }
  for (const k of ["kind", "member", "source"] as const)
    if (q[k]) {
      tests.push("t." + k + "=?");
      args.push(q[k]);
    }
  if (q.batch) {
    tests.push(
      "t.id IN (SELECT id FROM import_rows WHERE workspace=? AND batch=?)",
    );
    args.push(workspace, q.batch);
  }
  if (q.metric) tests.push(eligible[q.metric]);
  if (q.dimension && q.group !== undefined) {
    tests.push(grouping[q.dimension] + "=?");
    args.push(q.group);
  }
  if (q.wallet) {
    tests.push("(t.wallet=? OR t.destination=?)");
    args.push(q.wallet, q.wallet);
  }
  if (q.category) {
    tests.push(
      `(t.category=? OR t.category IN (SELECT id FROM categories WHERE workspace=t.workspace AND (parent=? OR merged=?)))`,
    );
    args.push(q.category, q.category, q.category);
  }
  if (q.min) {
    tests.push("t.amount>=CAST(? AS INTEGER)");
    args.push(q.min);
  }
  if (q.max) {
    tests.push("t.amount<=CAST(? AS INTEGER)");
    args.push(q.max);
  }
  for (const [term, columns] of [
    [
      q.q,
      "t.description||' '||t.merchant||' '||t.notes||' '||t.reference||' '||t.tags",
    ],
    [q.tag, "t.tags"],
    [q.merchant, "t.merchant"],
  ] as const) {
    if (term) {
      tests.push("instr(lower(" + columns + "),lower(?))>0");
      args.push(term);
    }
  }
  const d = q.order === "asc" ? "ASC" : "DESC";
  if (q.cursor) {
    tests.push(
      "(t.day,t.created,t.id) " +
        (d === "ASC" ? ">" : "<") +
        " (?,CAST(? AS INTEGER),?)",
    );
    args.push(...parse(cursor, q.cursor.split("/")));
  }
  const { results } = await c.env.DB.prepare(
    `SELECT ${projection} FROM transactions t WHERE ${tests.join(" AND ")} ORDER BY t.day ${d}, t.created ${d}, t.id ${d} LIMIT ?`,
  )
    .bind(...args, q.limit + 1)
    .all<Transaction>();
  const items = results.slice(0, q.limit),
    last = items.at(-1);
  return {
    items,
    next:
      results.length > q.limit && last
        ? [last.day, last.created, last.id].join("/")
        : null,
  };
}
const net =
  "CASE WHEN kind IN ('expense','fee') THEN amount WHEN kind='refund' THEN -amount ELSE 0 END";
export async function dashboard(c: Ctx) {
  const { from, to } = parse(range, c.req.query());
  const db = c.env.DB,
    w = c.var.session.workspace,
    prev = prior(from, to);
  const totals = (start: string, end: string) =>
    db
      .prepare(
        `SELECT CAST(coalesce(sum(CASE WHEN kind='income' THEN amount ELSE 0 END),0) AS TEXT) income,
 CAST(coalesce(sum(${net}),0) AS TEXT) expenses FROM transactions WHERE workspace=? AND status='posted' AND day BETWEEN ? AND ?`,
      )
      .bind(w, start, end);
  const balance = (until: string) =>
    db
      .prepare(
        `SELECT CAST(coalesce(sum(delta),0) AS TEXT) amount FROM movements WHERE workspace=? AND day<=?`,
      )
      .bind(w, until);
  const [period, previous, current, end, spending, recent] = await db.batch<
    Record<string, string>
  >([
    totals(from, to),
    totals(prev.from, prev.to),
    balance(jakartaDate(new Date())),
    balance(to),
    db
      .prepare(
        `SELECT coalesce(parent,merged,category) category,CAST(sum(${net}) AS TEXT) amount FROM
 (SELECT t.kind,t.amount,t.category,c.parent,c.merged FROM transactions t LEFT JOIN categories c ON c.id=t.category AND c.workspace=t.workspace
 WHERE t.workspace=? AND t.status='posted' AND t.day BETWEEN ? AND ? AND t.kind IN ('expense','fee','refund'))
 GROUP BY coalesce(parent,merged,category) HAVING sum(${net})<>0 ORDER BY sum(${net}) DESC LIMIT 8`,
      )
      .bind(w, from, to),
    db
      .prepare(
        `SELECT ${projection} FROM transactions t WHERE t.workspace=? AND t.status='posted' AND t.day BETWEEN ? AND ? AND t.kind!='opening' ORDER BY t.day DESC,t.created DESC,t.id DESC LIMIT 6`,
      )
      .bind(w, from, to),
  ]);
  const metrics = (result: typeof period) =>
    summary(result!.results[0]!.income!, result!.results[0]!.expenses!);
  return {
    current: current!.results[0]!.amount,
    periodEnd: end!.results[0]!.amount,
    summary: metrics(period),
    previous: metrics(previous),
    previousFrom: prev.from,
    previousTo: prev.to,
    spending: spending!.results,
    recent: recent!.results,
  };
}
