import credentials from "./agents/credentials";
import reviews from "./agents/drafts";
import { z } from "zod";
import { Hono } from "hono";
import planning from "./planning";
import imports from "./imports";
import analytics from "./analytics";
import ledger from "./ledger";
import { and, eq, asc, sql, getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { wallets, categories, members } from "@msf/database";
import {
  archive,
  category,
  id,
  invite,
  jakartaDate,
  merge,
  version,
  walletCreate,
  walletEdit,
} from "@msf/shared";
import {
  Problem,
  body,
  digest,
  fresh,
  identify,
  now,
  ok,
  parse,
  throttle,
  token,
  type Config,
  type Ctx,
} from "./core";

const app = new Hono<Config>();
const forbidden = () => new Problem(403, "FORBIDDEN");
const missing = () => new Problem(404, "NOT_FOUND");
const stale = () => new Problem(412, "STALE");
const conflict = () => new Problem(409, "CONFLICT");
const dbFor = (c: Ctx) => drizzle(c.env.DB);
const slug = (name: string) => name.toLowerCase();
app.use("*", async (c, next) => {
  const s = await identify(c);
  if (s.workspace !== c.req.param("workspace")) throw missing();
  if (
    c.req.method !== "GET" &&
    !(c.req.method === "POST" && c.req.path.endsWith("/transactions/search"))
  ) {
    if (s.role === "viewer") throw forbidden();
    await throttle(c, "write", s.id, 60, 60);
  }
  await next();
});
app.route("/", credentials);
app.route("/", reviews);
app.route("/", planning);
app.route("/", imports);
app.route("/", analytics);
app.route("/", ledger);
app.get("/foundation", async (c) => {
  const w = c.var.session.workspace,
    db = dbFor(c);
  const [people, cats, accounts] = await db.batch([
    db
      .select({ id: members.id, name: members.name, role: members.role })
      .from(members)
      .where(and(eq(members.workspace, w), eq(members.disabled, 0)))
      .limit(30),
    db
      .select()
      .from(categories)
      .where(eq(categories.workspace, w))
      .orderBy(asc(categories.name))
      .limit(300),
    db
      .select({
        ...getTableColumns(wallets),
        balance: sql<string>`CAST(coalesce((SELECT sum(delta) FROM movements m WHERE m.wallet=${wallets.id} AND m.workspace=${wallets.workspace} AND m.day<=${jakartaDate(new Date())}),0) AS TEXT)`,
        openingValue: sql<string>`CAST(coalesce((SELECT amount FROM transactions t WHERE t.wallet=${wallets.id} AND t.workspace=${wallets.workspace} AND t.kind='opening'),0) AS TEXT)`,
      })
      .from(wallets)
      .where(eq(wallets.workspace, w))
      .orderBy(asc(wallets.name))
      .limit(50),
  ]);
  return ok(c, {
    members: people,
    categories: cats,
    wallets: accounts.map(({ openingValue, ...row }) => ({
      ...row,
      opening: openingValue,
      included: !!row.included,
    })),
  });
});
function owner(c: Ctx) {
  if (c.var.session.role !== "owner") throw forbidden();
}

// Keep the mutation, optimistic version check, current authorization and audit in one D1 batch.
// A missing row or revoked session produces a NULL actor which forces a rollback.
async function commit(
  c: Ctx,
  statement: D1PreparedStatement,
  action: string,
  resource: string,
  before: unknown,
  after: unknown,
  key: string | null = null,
  hash: string | null = null,
  extra: D1PreparedStatement[] = [],
) {
  const s = c.var.session;
  await c.env.DB.batch([
    statement,
    c.env.DB.prepare(
      `INSERT INTO audit(id,workspace,actor,action,resource,created,request_id,before,after,operation,digest)
 VALUES(?,?,(SELECT m.id FROM members m JOIN sessions s ON m.id=s.member WHERE m.workspace=? AND m.id=? AND m.role=? AND m.disabled=0 AND s.digest=? AND s.expires>unixepoch() AND (?=0 OR s.created>=unixepoch()-300) AND changes()=1),?,?,unixepoch(),?,?,?,?,?)`,
    ).bind(
      crypto.randomUUID(),
      s.workspace,
      s.workspace,
      s.id,
      s.role,
      c.var.digest,
      Number(action === "invite" || action === "disable"),
      action,
      resource,
      c.var.requestId,
      JSON.stringify(before),
      JSON.stringify(after),
      key,
      hash,
    ),
    ...extra,
    c.env.DB.prepare(
      "UPDATE workspaces SET revision=revision+1 WHERE id=?",
    ).bind(s.workspace),
  ]);
}
app.post("/invitations", async (c) => {
  owner(c);
  fresh(c);
  const data = await body(c, invite),
    code = token(),
    s = c.var.session;
  const expires = now() + 900;
  await commit(
    c,
    c.env.DB.prepare(
      `INSERT INTO invitations(digest,workspace,name,role,issuer,expires)
 SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM members WHERE workspace=? AND disabled=0)<30`,
    ).bind(
      await digest(code),
      s.workspace,
      data.name,
      data.role,
      s.id,
      expires,
      s.workspace,
    ),
    "invite",
    crypto.randomUUID(),
    null,
    { role: data.role },
  );
  return ok(c, { code, expires }, 201);
});
app.post("/members/:id/disable", async (c) => {
  owner(c);
  fresh(c);
  await body(c, z.strictObject({}));
  const member = parse(id, c.req.param("id")),
    w = c.var.session.workspace;
  const found = await c.env.DB.prepare(
    "SELECT id FROM members WHERE id=? AND workspace=? AND role!='owner' AND disabled=0",
  )
    .bind(member, w)
    .first();
  if (!found) throw missing();
  await commit(
    c,
    c.env.DB.prepare(
      "UPDATE members SET disabled=1 WHERE workspace=? AND id=? AND role!='owner' AND disabled=0",
    ).bind(w, member),
    "disable",
    member,
    { active: true },
    { active: false },
  );
  return ok(c, { id: member });
});

async function find(c: Ctx, table: "wallets" | "categories", resource: string) {
  const item = await c.env.DB.prepare(
    "SELECT * FROM " + table + " WHERE workspace=? AND id=? AND archived=0",
  )
    .bind(c.var.session.workspace, resource)
    .first<{
      version: number;
      kind: string;
      parent: string | null;
      opening?: number;
    }>();
  if (!item) throw missing();
  return item;
}
async function replay(c: Ctx, key: string, hash: string) {
  const s = c.var.session;
  const existing = await c.env.DB.prepare(
    "SELECT resource,digest FROM audit WHERE workspace=? AND actor=? AND operation=?",
  )
    .bind(s.workspace, s.id, key)
    .first<{ resource: string; digest: string }>();
  if (!existing) return;
  if (existing.digest !== hash) throw new Problem(409, "KEY_REUSED");
  return ok(c, { id: existing.resource });
}
app.post("/wallets", async (c) => {
  owner(c);
  const data = await body(c, walletCreate);
  const key = parse(id, c.req.header("Idempotency-Key"));
  const hash = await digest(JSON.stringify(["create-wallet", data]));
  const existing = await replay(c, key, hash);
  if (existing) return existing;
  const w = c.var.session.workspace,
    resource = crypto.randomUUID(),
    day = jakartaDate(new Date());
  const stmt = c.env.DB.prepare(
    `INSERT INTO wallets(id,workspace,name,normalized,kind,icon,color,owner,included,opening,opened)
 SELECT ?,?,?,?,?,?,?,?,?,0,? WHERE EXISTS(SELECT 1 FROM members WHERE id=? AND workspace=? AND disabled=0)
 AND (SELECT count(*) FROM wallets WHERE workspace=?)<50 AND NOT EXISTS (SELECT 1 FROM financial_periods WHERE workspace=? AND closed=1 AND month>=?)`,
  ).bind(
    resource,
    w,
    data.name,
    slug(data.name),
    data.kind,
    data.icon,
    data.color,
    data.owner,
    Number(data.included),
    day,
    data.owner,
    w,
    w,
    w,
    day.slice(0, 7),
  );
  try {
    const opening =
      data.opening === "0"
        ? []
        : [
            c.env.DB.prepare(
              `INSERT INTO transactions(id,workspace,kind,amount,day,wallet,member,creator,created,source)
 VALUES(?,?,'opening',CAST(? AS INTEGER),?,?,?,?,unixepoch(),'system')`,
            ).bind(
              crypto.randomUUID(),
              w,
              data.opening,
              day,
              resource,
              data.owner,
              c.var.session.id,
            ),
          ];
    await commit(
      c,
      stmt,
      "create-wallet",
      resource,
      null,
      data,
      key,
      hash,
      opening,
    );
  } catch (error) {
    const retry = await replay(c, key, hash);
    if (retry) return retry;
    throw error;
  }
  return ok(c, { id: resource }, 201);
});
app.patch("/wallets/:id", async (c) => {
  owner(c);
  const w = c.var.session.workspace,
    resource = parse(id, c.req.param("id"));
  const data = await body(c, walletEdit.extend({ version }));
  const old = await find(c, "wallets", resource);
  if (old.version !== data.version) throw stale();
  const stmt = c.env.DB.prepare(
    `UPDATE wallets SET name=?,normalized=?,kind=?,icon=?,color=?,owner=?,included=?,version=version+1
 WHERE workspace=? AND id=? AND version=? AND archived=0 AND EXISTS(SELECT 1 FROM members WHERE id=? AND workspace=? AND disabled=0)`,
  ).bind(
    data.name,
    slug(data.name),
    data.kind,
    data.icon,
    data.color,
    data.owner,
    Number(data.included),
    w,
    resource,
    data.version,
    data.owner,
    w,
  );
  await commit(c, stmt, "edit-wallet", resource, old, data);
  return ok(c, { id: resource });
});
async function saveCategory(c: Ctx, resource?: string) {
  if (resource) owner(c);
  const w = c.var.session.workspace;
  const data = resource
    ? await body(c, category.extend({ version }))
    : await body(c, category);
  const old = resource ? await find(c, "categories", resource) : null;
  if (old && "version" in data && old.version !== data.version) throw stale();
  if (old && old.kind !== data.kind) throw conflict();
  const target = resource ?? crypto.randomUUID();
  if (data.parent === target) throw conflict();
  const parentGuard =
    "(? IS NULL OR EXISTS(SELECT 1 FROM categories WHERE workspace=? AND id=? AND kind=? AND parent IS NULL AND archived=0))";
  const values = [data.parent, w, data.parent, data.kind];
  const stmt = resource
    ? c.env.DB.prepare(
        `UPDATE categories SET name=?,normalized=?,icon=?,color=?,parent=?,label=CASE WHEN name=? THEN label ELSE NULL END,version=version+1
 WHERE workspace=? AND id=? AND archived=0 AND version=? AND ${parentGuard}
 AND (parent IS ? OR NOT EXISTS(SELECT 1 FROM budget_items i WHERE i.workspace=categories.workspace AND i.category=categories.id))
 AND (? IS NULL OR NOT EXISTS(SELECT 1 FROM categories WHERE workspace=? AND parent=? AND archived=0))`,
      ).bind(
        data.name,
        slug(data.name),
        data.icon,
        data.color,
        data.parent,
        data.name,
        w,
        resource,
        old!.version,
        ...values,
        data.parent,
        data.parent,
        w,
        resource,
      )
    : c.env.DB.prepare(
        `INSERT INTO categories(id,workspace,name,normalized,kind,icon,color,parent)
 SELECT ?,?,?,?,?,?,?,? WHERE ${parentGuard} AND (SELECT count(*) FROM categories WHERE workspace=?)<300`,
      ).bind(
        target,
        w,
        data.name,
        slug(data.name),
        data.kind,
        data.icon,
        data.color,
        data.parent,
        ...values,
        w,
      );
  await commit(
    c,
    stmt,
    resource ? "edit-category" : "create-category",
    target,
    old,
    data,
  );
  return ok(c, { id: target }, resource ? 200 : 201);
}
app.post("/categories", (c) => saveCategory(c));
app.patch("/categories/:id", (c) =>
  saveCategory(c, parse(id, c.req.param("id"))),
);
app.post("/categories/:id/merge", async (c) => {
  owner(c);
  const resource = parse(id, c.req.param("id")),
    w = c.var.session.workspace,
    data = await body(c, merge);
  const source = await find(c, "categories", resource),
    target = await find(c, "categories", data.target);
  if (source.version !== data.version || target.version !== data.targetVersion)
    throw stale();
  if (
    resource === data.target ||
    target.kind !== source.kind ||
    target.parent !== source.parent
  )
    throw conflict();
  const stmt = c.env.DB.prepare(
    `UPDATE categories SET archived=1,merged=?,version=version+1
 WHERE workspace=? AND id=? AND version=? AND archived=0
 AND NOT EXISTS(SELECT 1 FROM budget_items i WHERE i.workspace=categories.workspace AND i.category=categories.id AND NOT EXISTS(SELECT 1 FROM financial_periods f WHERE f.workspace=i.workspace AND f.month=i.month AND f.closed=1))
 AND NOT EXISTS(SELECT 1 FROM categories WHERE workspace=? AND ((parent=? AND archived=0) OR merged=?))
 AND EXISTS(SELECT 1 FROM categories WHERE workspace=? AND id=? AND version=? AND archived=0)`,
  ).bind(
    data.target,
    w,
    resource,
    data.version,
    w,
    resource,
    resource,
    w,
    data.target,
    data.targetVersion,
  );
  await commit(c, stmt, "merge", resource, source, data);
  return ok(c, { id: resource });
});
for (const table of ["categories", "wallets"] as const) {
  app.post("/" + table + "/:id/archive", async (c) => {
    owner(c);
    const resource = parse(id, c.req.param("id")),
      w = c.var.session.workspace,
      data = await body(c, archive);
    const old = await find(c, table, resource);
    if (old.version !== data.version) throw stale();
    if (
      table === "wallets" &&
      (await c.env.DB.prepare(
        "SELECT 1 FROM movements WHERE workspace=? AND wallet=? GROUP BY wallet HAVING sum(delta)<>0",
      )
        .bind(w, resource)
        .first())
    )
      throw new Problem(409, "NON_ZERO");
    const stmt =
      table === "wallets"
        ? c.env.DB.prepare(
            "UPDATE wallets SET archived=1,version=version+1 WHERE workspace=? AND id=? AND version=? AND archived=0 AND NOT EXISTS(SELECT 1 FROM savings_goals g WHERE g.workspace=wallets.workspace AND g.wallet=wallets.id AND g.paused=0) AND coalesce((SELECT sum(delta) FROM movements WHERE workspace=wallets.workspace AND wallet=wallets.id),0)=0",
          ).bind(w, resource, data.version)
        : c.env.DB.prepare(
            `UPDATE categories SET archived=1,version=version+1 WHERE workspace=? AND id=? AND version=? AND archived=0
 AND NOT EXISTS(SELECT 1 FROM budget_items i WHERE i.workspace=categories.workspace AND i.category=categories.id AND NOT EXISTS(SELECT 1 FROM financial_periods f WHERE f.workspace=i.workspace AND f.month=i.month AND f.closed=1))
 AND NOT EXISTS(SELECT 1 FROM categories WHERE workspace=? AND ((parent=? AND archived=0) OR merged=?))`,
          ).bind(w, resource, data.version, w, resource, resource);
    await commit(c, stmt, "archive-" + table, resource, old, {
      archived: true,
    });
    return ok(c, { id: resource });
  });
}
export default app;
