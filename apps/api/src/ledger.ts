import { Hono } from "hono";
import {
  filters,
  id,
  posting,
  editPosting,
  voidPosting,
  jakartaDate,
  type Posting,
  type Transaction,
} from "@msf/shared";
import {
  body,
  digest,
  ok,
  parse,
  Problem,
  type Config,
  type Ctx,
} from "./core";
import { dashboard, findRecord, history, search } from "./reports";

const api = new Hono<Config>();
const resource = (c: Ctx) => parse(id, c.req.param("id"));
const conflict = (reason: string) => new Problem(409, reason);
type RecordInput = Posting & { version?: number };
type Command = {
  action: "post" | "replace" | "void";
  record?: string;
  data:
    RecordInput | { version: number; confirmOverdraft: boolean; notes: string };
};

async function validate(c: Ctx, input: RecordInput, old?: Transaction) {
  const db = c.env.DB,
    w = c.var.session.workspace;
  const data = { ...input, member: input.member ?? c.var.session.id };
  if (data.day > jakartaDate(new Date())) throw new Problem(422, "FUTURE_DATE");
  if (data.kind === "refund") {
    if (old && old.related !== data.related) throw conflict("INVALID_REFUND");
    const original = await findRecord(c, data.related!);
    if (c.var.session.role !== "owner" && original.creator !== c.var.session.id)
      throw new Problem(403, "FORBIDDEN");
    if (
      original.kind !== "expense" ||
      original.status !== "posted" ||
      original.day > data.day ||
      original.id === old?.id
    )
      throw conflict("INVALID_REFUND");
    const returned = await db
      .prepare(
        "SELECT CAST(coalesce(sum(amount),0) AS TEXT) AS refunded FROM transactions WHERE workspace=? AND related=? AND id<>? AND status='posted' AND kind='refund'",
      )
      .bind(w, original.id, old?.id ?? "")
      .first<string>("refunded");
    if (BigInt(returned ?? "0") + BigInt(data.amount) > BigInt(original.amount))
      throw conflict("REFUND_LIMIT");
    data.category = original.category;
    data.classification = original.classification;
  }
  if (data.kind === "income" || data.kind === "expense") {
    const active = await db
      .prepare(
        "SELECT id FROM categories WHERE workspace=? AND id=? AND kind=? AND archived=0",
      )
      .bind(w, data.category, data.kind)
      .first();
    if (!active) throw new Problem(422, "INVALID_CATEGORY");
  }
  const member = await db
    .prepare("SELECT id FROM members WHERE workspace=? AND id=? AND disabled=0")
    .bind(w, data.member)
    .first();
  if (!member) throw new Problem(422, "INVALID_MEMBER");
  if (!data.confirmDuplicate) {
    const match = await db
      .prepare(
        `SELECT 1 FROM transactions WHERE workspace=? AND wallet=? AND status='posted' AND day=? AND amount=CAST(? AS INTEGER)
 AND kind=? AND category IS ? AND destination IS ? AND related IS ? AND id<>? AND description=? AND merchant=? AND reference=? LIMIT 1`,
      )
      .bind(
        w,
        data.wallet,
        data.day,
        data.amount,
        data.kind,
        data.category,
        data.destination,
        data.related,
        old?.id ?? "",
        data.description,
        data.merchant,
        data.reference,
      )
      .first();
    if (match) throw conflict("POSSIBLE_DUPLICATE");
  }
  return data;
}
async function checkBalances(
  c: Ctx,
  old: Transaction | undefined,
  data: Posting | undefined,
  command: Command,
) {
  return checkWalletChanges(c, old, data ? [data] : [], command.data);
}
export async function checkWalletChanges(
  c: Ctx,
  old: Transaction | undefined,
  postings: Posting[],
  consent: { confirmOverdraft: boolean; notes: string },
) {
  const changes = new Map<string, bigint>();
  function apply(row: Transaction | Posting, direction: bigint) {
    const amount = BigInt(row.amount) * direction;
    const delta = ["income", "refund"].includes(row.kind) ? amount : -amount;
    changes.set(
      row.wallet,
      (changes.get(row.wallet) ?? 0n) + delta - BigInt(row.fee) * direction,
    );
    if (row.destination)
      changes.set(
        row.destination,
        (changes.get(row.destination) ?? 0n) + amount,
      );
  }
  if (old) apply(old, -1n);
  for (const row of postings) apply(row, 1n);
  const ids = Array.from(changes.keys()),
    w = c.var.session.workspace;
  const { results } = await c.env.DB.prepare(
    `SELECT a.id,CAST(coalesce(sum(m.delta),0) AS TEXT) balance FROM wallets a
 LEFT JOIN movements m ON m.workspace=a.workspace AND m.wallet=a.id WHERE a.workspace=? AND a.archived=0 AND a.id IN (${ids.map(() => "?").join(",")}) GROUP BY a.id`,
  )
    .bind(w, ...ids)
    .all<{ id: string; balance: string }>();
  if (results.length !== ids.length) throw new Problem(422, "INVALID_WALLET");
  for (const row of results) {
    const delta = changes.get(row.id)!;
    const ending = BigInt(row.balance) + delta;
    if (ending > 9223372036854775807n || ending < -9223372036854775808n)
      throw conflict("LIMIT");
    if (
      delta < 0n &&
      ending < 0n &&
      (!consent.confirmOverdraft || !consent.notes.trim())
    )
      throw conflict("OVERDRAFT");
  }
}

export function insert(
  c: Ctx,
  record: string,
  data: Posting & { member: string },
  old?: Transaction,
  source: "manual" | "agent" = "manual",
) {
  const s = c.var.session;
  const statements = [
    c.env.DB.prepare(
      `INSERT INTO transactions(id,workspace,kind,amount,day,wallet,destination,category,member,creator,created,description,merchant,notes,tags,reference,classification,related,replaces,recurrence,source)
 VALUES(?,?,?,CAST(? AS INTEGER),?,?,?,?,?,?,unixepoch(),?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      record,
      s.workspace,
      data.kind,
      data.amount,
      data.day,
      data.wallet,
      data.destination,
      data.category,
      data.member,
      old?.creator ?? s.id,
      data.description,
      data.merchant,
      data.notes,
      data.tags,
      data.reference,
      data.classification,
      data.related,
      old?.id ?? null,
      data.recurrence,
      old?.source ?? source,
    ),
  ];
  if (data.fee !== "0")
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO transactions(id,workspace,kind,amount,day,wallet,member,creator,created,related,source)
 VALUES(?,?,'fee',CAST(? AS INTEGER),?,?,?,?,unixepoch(),?,?)`,
      ).bind(
        crypto.randomUUID(),
        s.workspace,
        data.fee,
        data.day,
        data.wallet,
        data.member,
        old?.creator ?? s.id,
        record,
        old?.source ?? source,
      ),
    );
  return statements;
}
async function execute(c: Ctx, command: Command, key: string, hash: string) {
  const s = c.var.session,
    w = s.workspace,
    db = c.env.DB;
  const revision = await db
    .prepare("SELECT revision FROM workspaces WHERE id=?")
    .bind(w)
    .first<number>("revision");
  const old = command.record ? await findRecord(c, command.record) : undefined;
  if (old) {
    if (s.role !== "owner" && s.id !== old.creator)
      throw new Problem(403, "FORBIDDEN");
    if (old.status !== "posted" || old.version !== command.data.version)
      throw new Problem(412, "STALE");
    if (
      old.kind === "transfer" &&
      (await db
        .prepare("SELECT 1 FROM goal_entries WHERE workspace=? AND transfer=?")
        .bind(w, old.id)
        .first())
    )
      throw conflict("GOAL_LINK");
    if (old.kind === "opening" || old.kind === "fee")
      throw conflict("LINKED_ENTRY");
    if (
      old.kind === "expense" &&
      (await db
        .prepare(
          "SELECT id FROM transactions WHERE workspace=? AND related=? AND kind='refund' AND status='posted' LIMIT 1",
        )
        .bind(w, old.id)
        .first())
    )
      throw conflict("HAS_REFUND");
  }
  const data =
    "amount" in command.data ? await validate(c, command.data, old) : undefined;
  if (old && data && old.kind !== data.kind)
    throw new Problem(422, "INVALID_KIND");
  await checkBalances(c, old, data, command);
  const earliest = [old?.day, data?.day]
    .filter((v): v is string => !!v)
    .sort()[0]!
    .slice(0, 7);
  const closed = db
    .prepare(
      "SELECT 1 FROM financial_periods WHERE workspace=? AND closed=1 AND month>=? LIMIT 1",
    )
    .bind(w, earliest);
  if (await closed.first()) throw conflict("PERIOD_CLOSED");
  const result = data ? crypto.randomUUID() : old!.id;
  // All balance-affecting writes and catalog changes advance the revision.
  // The checks above remain valid only if this compare-and-swap wins. The
  // NOT NULL audit actor converts a zero-row update into a batch rollback.
  const batch = [
    db
      .prepare(
        `UPDATE workspaces SET revision=revision+1 WHERE id=? AND revision=?
 AND NOT EXISTS(SELECT 1 FROM financial_periods WHERE workspace=? AND closed=1 AND month>=?)`,
      )
      .bind(w, revision, w, earliest),
    db
      .prepare(
        `INSERT INTO audit (id,workspace,actor,action,resource,created,request_id,before,after,operation,digest)
 VALUES(?,?,(SELECT m.id FROM members m JOIN sessions s ON s.member=m.id WHERE m.workspace=? AND m.id=? AND m.role=? AND m.disabled=0 AND s.digest=? AND s.expires>unixepoch() AND changes()=1),?,?,unixepoch(),?,?,?,?,?)`,
      )
      .bind(
        crypto.randomUUID(),
        w,
        w,
        s.id,
        s.role,
        c.var.digest,
        "transaction-" + command.action,
        result,
        c.var.requestId,
        JSON.stringify(
          old
            ? {
                id: old.id,
                version: old.version,
                amount: old.amount,
                fee: old.fee,
              }
            : null,
        ),
        JSON.stringify({
          id: result,
          amount: data?.amount,
          fee: data?.fee,
          overdraft: command.data.confirmOverdraft,
          reason: command.action === "void" ? command.data.notes : undefined,
        }),
        key,
        hash,
      ),
  ];
  if (old)
    batch.push(
      db
        .prepare(
          `UPDATE transactions SET status='voided',version=version+1 WHERE workspace=? AND status='posted' AND (id=? OR (kind='fee' AND related=?))`,
        )
        .bind(w, old.id, old.id),
    );
  if (data) batch.push(...insert(c, result, data, old));
  await db.batch(batch);
  return ok(c, { id: result }, command.action === "post" ? 201 : 200);
}
async function write(c: Ctx, command: Command) {
  const s = c.var.session;
  if (s.role === "viewer") throw new Problem(403, "FORBIDDEN");
  const key = parse(id, c.req.header("Idempotency-Key")),
    hash = await digest(JSON.stringify(command));
  async function replay() {
    const existing = await c.env.DB.prepare(
      "SELECT resource,digest FROM audit WHERE workspace=? AND actor=? AND operation=?",
    )
      .bind(s.workspace, s.id, key)
      .first<{ resource: string; digest: string }>();
    if (!existing) return;
    if (existing.digest !== hash) throw conflict("KEY_REUSED");
    return ok(c, { id: existing.resource });
  }
  const hit = await replay();
  if (hit) return hit;
  try {
    return await execute(c, command, key, hash);
  } catch (error) {
    // A concurrent retry may have committed between preflight reads.
    const retry = await replay();
    if (retry) return retry;
    if (
      error instanceof Error &&
      /constraint failed: audit.actor/i.test(error.message)
    )
      throw conflict("RETRY_WRITE");
    throw error;
  }
}
api.get("/dashboard", async (c) => ok(c, await dashboard(c)));
api.get("/transactions", async (c) => {
  const q = c.req.query();
  if (
    Object.keys(q).some(
      (k) =>
        ![
          "from",
          "to",
          "status",
          "order",
          "limit",
          "cursor",
          "kind",
          "source",
        ].includes(k),
    )
  )
    throw new Problem(422, "INVALID_INPUT");
  return ok(
    c,
    await search(c, {
      ...q,
      limit: q.limit === undefined ? undefined : Number(q.limit),
    }),
  );
});
api.get("/transactions/suggestions", async (c) => {
  const kind = c.req.query("kind");
  if (kind !== "expense" && kind !== "income")
    throw new Problem(422, "INVALID_INPUT");
  const { workspace, id: creator } = c.var.session;
  const { results } = await c.env.DB.prepare(
    `SELECT category,count(*) uses,max(description) sample,max(merchant) merchant FROM
 (SELECT category,description,merchant FROM transactions WHERE workspace=? AND creator=? AND status='posted' AND kind=?
 ORDER BY day DESC,created DESC LIMIT 150) GROUP BY category ORDER BY uses DESC,category LIMIT 12`,
  )
    .bind(workspace, creator, kind)
    .all();
  return ok(c, results);
});
api.post("/transactions/search", async (c) =>
  ok(c, await search(c, await body(c, filters))),
);
api.get("/transactions/:id", async (c) =>
  ok(c, await findRecord(c, resource(c))),
);
api.get("/transactions/:id/history", async (c) =>
  ok(c, await history(c, resource(c))),
);
api.post("/transactions", async (c) =>
  write(c, { action: "post", data: await body(c, posting) }),
);
api.patch("/transactions/:id", async (c) =>
  write(c, {
    action: "replace",
    record: resource(c),
    data: await body(c, editPosting),
  }),
);
api.post("/transactions/:id/void", async (c) =>
  write(c, {
    action: "void",
    record: resource(c),
    data: await body(c, voidPosting),
  }),
);
export default api;
