import agents from "./agents";
import workspace from "./workspace";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { Problem, type Config } from "./core";
import auth from "./auth";
const app = new Hono<Config>();
app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  c.header("X-Request-ID", c.var.requestId);
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'",
  );
  c.header("Vary", "Origin");
  const origin = c.req.header("Origin");
  const local =
    c.env.VERSION === "local" &&
    c.env.APP_ORIGIN === "http://localhost:5173" &&
    [
      "http://localhost",
      "http://127.0.0.1:8787",
      "http://127.0.0.1:18787",
      "http://localhost:8787",
    ].includes(new URL(c.req.url).origin);
  const release =
    /^[0-9a-f]{40}$/.test(c.env.VERSION) &&
    /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(c.env.APP_ORIGIN) &&
    /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(c.env.API_ORIGIN) &&
    new URL(c.req.url).origin === c.env.API_ORIGIN;
  if (!c.env.DB || (!local && !release))
    throw new Problem(503, "CONFIGURATION");
  const agent = c.req.path.startsWith("/api/v1/agent/");
  if (
    agent &&
    (origin !== undefined || c.req.header("Sec-Fetch-Site") !== undefined)
  )
    throw new Problem(403, "ORIGIN");
  if (origin !== undefined && origin !== c.env.APP_ORIGIN)
    throw new Problem(403, "ORIGIN");
  if (origin === c.env.APP_ORIGIN)
    c.header("Access-Control-Allow-Origin", origin);
  if (!["GET", "HEAD"].includes(c.req.method)) {
    if (!origin && (!agent || c.req.method !== "POST"))
      throw new Problem(403, "ORIGIN");
    if (c.req.method === "OPTIONS") {
      c.header(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, Idempotency-Key, X-Revision",
      );
      c.header("Access-Control-Allow-Methods", "GET, POST, PATCH");
      return c.body(null, 204);
    }
    if (
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
        c.req.header("Content-Type") ?? "",
      )
    )
      throw new Problem(415, "JSON_ONLY");
  }
  await next();
});
app.use(
  "*",
  bodyLimit({
    maxSize: 32768,
    onError: () => {
      throw new Problem(413, "TOO_LARGE");
    },
  }),
);
app.onError((error, c) => {
  const issue =
    error instanceof Problem
      ? error
      : /constraint failed/i.test(error.message)
        ? new Problem(409, "CONFLICT")
        : new Problem(503, "UNAVAILABLE");
  if (issue.status >= 500)
    console.error(
      JSON.stringify({
        event: "request_failed",
        requestId: c.var.requestId,
        status: issue.status,
      }),
    );
  return c.json(
    { error: { code: issue.message }, requestId: c.var.requestId },
    issue.status,
  );
});
app.notFound((c) =>
  c.json({ error: { code: "NOT_FOUND" }, requestId: c.var.requestId }, 404),
);
app.get("/health", (c) => c.json({ status: "ok", version: c.env.VERSION }));
app.route("/api/v1/agent", agents);
app.route("/api/v1/auth", auth);
app.route("/api/v1/workspaces/:workspace", workspace);
export default app;
