import { Hono } from "hono";
import { id } from "@msf/shared";
import { credentialCommand, type Scope } from "@msf/shared/agent";
import {
  body,
  denied,
  digest,
  fresh,
  now,
  ok,
  parse,
  Problem,
  throttle,
  token,
  type Config,
  type Ctx,
} from "../core";

export const forbidden = () => new Problem(403, "FORBIDDEN");
export const stale = () => new Problem(412, "STALE");
export const conflict = (code: string) => new Problem(409, code);
export type Principal = {
  workspace: string;
  id: string;
  generation: number;
  digest: string;
  scopes: string;
};
const encoder = new TextEncoder();
export async function identifyAgent(c: Ctx, permission: Scope) {
  const db = c.env.DB;
  await throttle(
    c,
    "agent-network",
    c.req.header("CF-Connecting-IP") ?? "local",
    120,
    60,
  );
  const match = c.req
    .header("Authorization")
    ?.match(/^Bearer msf_([a-f0-9-]{36})\.([a-f0-9]{64})$/);
  if (!match || !id.safeParse(match[1]).success) throw denied();
  const principal = await db
    .prepare(
      "SELECT id,workspace,generation,digest,scopes FROM agent_keys WHERE id=? AND revoked IS NULL AND expires>unixepoch()",
    )
    .bind(match[1])
    .first<Principal>();
  const hash = await digest(match[2]!);
  const equal = crypto.subtle.timingSafeEqual(
    encoder.encode(hash),
    encoder.encode(principal?.digest ?? "0".repeat(64)),
  );
  if (!equal || !principal) throw denied();
  await throttle(c, "agent", principal.id, 60, 60);
  if (!JSON.parse(principal.scopes).includes(permission)) throw forbidden();
  if (permission === "drafts:write")
    await throttle(c, "agent-write", principal.id, 15, 60);
  return principal;
}
// Verify the current generation again after gathering a read or resolving a replay.
export async function touch(c: Ctx, a: Principal) {
  const live = await c.env.DB.prepare(
    "UPDATE agent_keys SET last_used=unixepoch() WHERE workspace=? AND id=? AND generation=? AND revoked IS NULL AND expires>unixepoch() RETURNING id",
  )
    .bind(a.workspace, a.id, a.generation)
    .first();
  if (!live) throw denied();
}
type Change = {
  resource: string;
  revision: number;
  writes: D1PreparedStatement[];
  secret?: string;
  before?: unknown;
  guard?: { sql: string; args: (string | number)[] };
};
export async function humanWrite(
  c: Ctx,
  action: string,
  input: unknown,
  prepare: () => Promise<Change>,
  ownerOnly = false,
) {
  const s = c.var.session,
    w = s.workspace,
    db = c.env.DB;
  if (s.role === "viewer" || (ownerOnly && s.role !== "owner"))
    throw forbidden();
  if (ownerOnly) fresh(c);
  const key = parse(id, c.req.header("Idempotency-Key")),
    hash = await digest(JSON.stringify([action, input]));
  async function replay() {
    const row = await db
      .prepare(
        "SELECT digest,resource FROM audit WHERE workspace=? AND actor=? AND operation=?",
      )
      .bind(w, s.id, key)
      .first<{ digest: string; resource: string }>();
    if (!row) return;
    if (row.digest !== hash) throw conflict("KEY_REUSED");
    return ok(c, { id: row.resource, replayed: true });
  }
  const prior = await replay();
  if (prior) return prior;
  try {
    const v = await prepare();
    await db.batch([
      db
        .prepare(
          "UPDATE workspaces SET revision=revision+1 WHERE id=? AND revision=? " +
            (v.guard?.sql ?? ""),
        )
        .bind(w, v.revision, ...(v.guard?.args ?? [])),
      db
        .prepare(
          `INSERT INTO audit(id,workspace,actor,action,resource,created,request_id,operation,digest,before,after)
 VALUES(?,?,(SELECT m.id FROM members m JOIN sessions s ON m.id=s.member WHERE m.workspace=? AND m.id=? AND m.role=? AND m.disabled=0 AND s.digest=? AND s.expires>unixepoch() AND (?=0 OR s.created>=unixepoch()-300) AND changes()=1),?,?,unixepoch(),?,?,?,?,?)`,
        )
        .bind(
          crypto.randomUUID(),
          w,
          w,
          s.id,
          s.role,
          c.var.digest,
          Number(ownerOnly),
          action,
          v.resource,
          c.var.requestId,
          key,
          hash,
          JSON.stringify(v.before ?? null),
          JSON.stringify(input),
        ),
      ...v.writes,
    ]);
    return ok(c, { id: v.resource, secret: v.secret });
  } catch (e) {
    const hit = await replay();
    if (hit) return hit;
    if (e instanceof Error && /constraint failed: audit.actor/i.test(e.message))
      throw stale();
    throw e;
  }
}
const api = new Hono<Config>();
api.get("/credentials", async (c) => {
  const s = c.var.session;
  if (s.role !== "owner") throw forbidden();
  const { results } = await c.env.DB.prepare(
    `SELECT id,name,scopes,generation,created,expires,revoked,last_used lastUsed FROM agent_keys WHERE workspace=? ORDER BY revoked IS NULL DESC,created DESC LIMIT 50`,
  )
    .bind(s.workspace)
    .all<{ scopes: string }>();
  return ok(
    c,
    results.map((v) => ({ ...v, scopes: JSON.parse(v.scopes) })),
  );
});
api.post("/credentials", async (c) => {
  const v = await body(c, credentialCommand),
    db = c.env.DB,
    s = c.var.session,
    w = s.workspace;
  return humanWrite(
    c,
    "credential-" + v.action,
    v,
    async () => {
      const revision = (await db
        .prepare("SELECT revision FROM workspaces WHERE id=?")
        .bind(w)
        .first<number>("revision"))!;
      const resource = v.action === "issue" ? crypto.randomUUID() : v.id;
      if (v.action === "issue") {
        if (
          await db
            .prepare(
              "SELECT 1 FROM agent_keys WHERE workspace=? AND revoked IS NULL LIMIT 1 OFFSET 19",
            )
            .bind(w)
            .first()
        )
          throw conflict("KEY_LIMIT");
      } else if (
        !(await db
          .prepare(
            "SELECT 1 FROM agent_keys WHERE workspace=? AND id=? AND generation=? AND revoked IS NULL",
          )
          .bind(w, resource, v.generation)
          .first())
      )
        throw stale();
      if (v.action === "revoke")
        return {
          resource,
          revision,
          writes: [
            db
              .prepare(
                "UPDATE agent_keys SET revoked=unixepoch() WHERE workspace=? AND id=? AND generation=? AND revoked IS NULL",
              )
              .bind(w, resource, v.generation),
          ],
        };
      const secret = token(),
        hash = await digest(secret),
        expires = now() + 86400 * v.days;
      const write =
        v.action === "issue"
          ? db
              .prepare(
                "INSERT INTO agent_keys(id,workspace,name,issuer,scopes,digest,created,expires) VALUES(?,?,?,?,?,?,unixepoch(),?)",
              )
              .bind(
                resource,
                w,
                v.name,
                s.id,
                JSON.stringify(v.scopes),
                hash,
                expires,
              )
          : db
              .prepare(
                "UPDATE agent_keys SET generation=generation+1,digest=?,expires=?,last_used=NULL WHERE workspace=? AND id=? AND generation=? AND revoked IS NULL",
              )
              .bind(hash, expires, w, resource, v.generation);
      return {
        resource,
        revision,
        writes: [write],
        secret: "msf_" + resource + "." + secret,
      };
    },
    true,
  );
});
export default api;
