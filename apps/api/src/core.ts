import type { Context } from "hono";
import { z } from "zod";
import type { Session } from "@msf/shared";
export type Config = {
  Bindings: Omit<Env, "APP_ORIGIN" | "VERSION" | "API_ORIGIN"> & {
    APP_ORIGIN: string;
    API_ORIGIN: string;
    VERSION: string;
  };
  Variables: { requestId: string; session: Session; digest: string };
};
export type Ctx = Context<Config>;
export class Problem extends Error {
  constructor(
    readonly status:
      400 | 401 | 403 | 404 | 409 | 412 | 413 | 415 | 422 | 429 | 503,
    code: string,
  ) {
    super(code);
  }
}
export const denied = () => new Problem(401, "AUTH_REQUIRED");
export const now = () => Math.floor(Date.now() / 1000);
function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}
export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(value: string) {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );
}
export function parse<S extends z.ZodType>(s: S, input: unknown): z.output<S> {
  const result = s.safeParse(input);
  if (!result.success) throw new Problem(422, "INVALID_INPUT");
  return result.data;
}
export async function body<S extends z.ZodType>(c: Ctx, schema: S) {
  const input: unknown = await c.req.json().catch(() => {
    throw new Problem(400, "BAD_JSON");
  });
  return parse(schema, input);
}
export const ok = (c: Ctx, data: unknown, status: 200 | 201 = 200) =>
  c.json({ data, requestId: c.var.requestId }, status);
export async function throttle(
  c: Ctx,
  kind: string,
  subject: string,
  max: number,
  seconds: number,
) {
  const time = now();
  const bucket = await digest(
    kind + ":" + subject + ":" + Math.floor(time / seconds),
  );
  const current = await c.env.DB.prepare(
    "INSERT INTO limits(bucket,count,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<? RETURNING count",
  )
    .bind(bucket, time + seconds, max)
    .first();
  if (!current) {
    c.header("Retry-After", String(seconds - (time % seconds)));
    throw new Problem(429, "SLOW_DOWN");
  }
}
export async function identify(c: Ctx) {
  const key = c.req
    .header("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!key) throw denied();
  const hash = await digest(key);
  const session = await c.env.DB.prepare(
    `SELECT m.id,m.name,m.role,m.workspace,w.name AS family,s.expires,s.created
 FROM sessions s JOIN members m ON m.id=s.member JOIN workspaces w ON w.id=m.workspace
 WHERE s.digest=? AND s.expires>unixepoch() AND m.disabled=0`,
  )
    .bind(hash)
    .first<Session>();
  if (!session) throw denied();
  c.set("digest", hash);
  c.set("session", session);
  return session;
}
export function fresh(c: Ctx) {
  if (c.var.session.created < now() - 300)
    throw new Problem(403, "REAUTHENTICATE");
}
