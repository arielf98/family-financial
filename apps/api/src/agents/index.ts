import { Hono } from "hono";
import { range, summary } from "@msf/shared";
import {
  permissions,
  monthQuery,
  ownQuery,
  txQuery,
  type Scope,
} from "@msf/shared/agent";
import { status, usage, reconciled } from "@msf/shared/planning";
import { parse, ok, Problem, type Ctx, type Config } from "../core";
import { search } from "../reports";
import { report } from "../planning/report";
import { grouping, eligible } from "../dimensions";
import { identifyAgent, touch, type Principal } from "./credentials";
import { submit } from "./drafts";

const api = new Hono<Config>();
async function read(c: Ctx, a: Principal, scope: Scope) {
  const db = c.env.DB,
    w = a.workspace,
    q = c.req.query();
  const list = async (sql: string, ...args: string[]) =>
    (
      await db
        .prepare(sql)
        .bind(w, ...args)
        .all()
    ).results;
  switch (scope) {
    case "wallets:read":
      return list(
        "SELECT id,name,kind FROM wallets WHERE workspace=? AND archived=0 ORDER BY name,id LIMIT 50",
      );
    case "categories:read":
      return list(
        "SELECT id,name,kind,parent FROM categories WHERE workspace=? AND archived=0 ORDER BY name,id LIMIT 300",
      );
    case "drafts:read": {
      const { before } = parse(ownQuery, q);
      const cursor = before
        ? await db
            .prepare(
              "SELECT rowid n FROM agent_drafts WHERE workspace=? AND agent=? AND id=?",
            )
            .bind(w, a.id, before)
            .first<number>("n")
        : Number.MAX_SAFE_INTEGER;
      if (!cursor) throw new Problem(404, "NOT_FOUND");
      const { results } = await db
        .prepare(
          "SELECT id,status,version,created FROM agent_drafts WHERE workspace=? AND agent=? AND rowid<? ORDER BY rowid DESC LIMIT 26",
        )
        .bind(w, a.id, cursor)
        .all<{ id: string }>();
      return {
        items: results.slice(0, 25),
        nextCursor: results.length > 25 ? results[24]!.id : null,
      };
    }
    case "transactions:read": {
      const page = await search(c, { ...parse(txQuery, q), limit: 25 }, w);
      return {
        items: page.items.map((r) => ({
          id: r.id,
          kind: r.kind,
          amountIdr: r.amount,
          effectiveDate: r.day,
          walletId: r.wallet,
          categoryId: r.category,
          destinationId: r.destination,
          source: r.source,
          description: r.description,
        })),
        nextCursor: page.next,
      };
    }
    case "summary:read":
    case "spending:read": {
      const { from, to } = parse(range, q);
      const net =
        "CASE WHEN t.kind IN ('expense','fee') THEN t.amount WHEN t.kind='refund' THEN -t.amount ELSE 0 END";
      if (scope === "spending:read")
        return list(
          "SELECT " +
            grouping.category +
            " categoryId,CAST(sum(" +
            net +
            ") AS TEXT) amountIdr FROM transactions t WHERE t.workspace=? AND t.status='posted' AND t.day BETWEEN ? AND ? AND " +
            eligible.expenses +
            " GROUP BY 1 ORDER BY sum(" +
            net +
            ") DESC LIMIT 301",
          from,
          to,
        );
      const r = await db
        .prepare(
          `SELECT CAST(coalesce(sum(CASE WHEN t.kind='income' THEN t.amount ELSE 0 END),0) AS TEXT) income,CAST(coalesce(sum(${net}),0) AS TEXT) expenses FROM transactions t WHERE t.workspace=? AND t.status='posted' AND t.day BETWEEN ? AND ?`,
        )
        .bind(w, from, to)
        .first<{ income: string; expenses: string }>();
      return summary(r!.income, r!.expenses);
    }
    case "budgets:read":
    case "reviews:read": {
      const { month } = parse(monthQuery, q),
        r = await report(c, month, w);
      if (scope === "reviews:read")
        return {
          month,
          closed: r.closed,
          current: r.current,
          previous: r.previous,
          reconciled: r.wallets.every(reconciled),
          pending: r.pending + r.importCount,
        };
      const cap = (used: string, limit: string | null) => ({
        used,
        limit,
        usageBps: usage(used, limit),
        status: status(used, limit),
      });
      return {
        month,
        ...cap(r.current.expenses, r.overall),
        categories: r.groups
          .filter((g) => g.amount !== null)
          .map((g) => ({ categoryId: g.category, ...cap(g.used, g.amount) })),
      };
    }
    default:
      throw new Problem(403, "FORBIDDEN");
  }
}
for (const [route, scope] of Object.entries(permissions)) {
  const [method, path] = route.split(" ");
  api.on(method!, path!, async (c) => {
    const a = await identifyAgent(c, scope);
    const query = c.req.queries();
    if (
      Object.values(query).some((v) => v?.length !== 1) ||
      (["wallets:read", "categories:read", "drafts:write"].includes(scope) &&
        Object.keys(query).length)
    )
      throw new Problem(422, "INVALID_INPUT");
    if (scope === "drafts:write") return submit(c, a, path === "/drafts/batch");
    const data = await read(c, a, scope);
    await touch(c, a);
    return ok(c, data);
  });
}
export default api;
