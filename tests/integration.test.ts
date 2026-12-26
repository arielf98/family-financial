import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, test, expect } from "vitest";
import { hash, origin, runtime, secret } from "./runtime";
let env: Awaited<ReturnType<typeof runtime>>;
const other = randomUUID(),
  owner = randomUUID(),
  viewer = randomUUID(),
  member = randomUUID(),
  alien = randomUUID();
const tokens = new Map<string, string>();
const account = {
  name: "Bank utama",
  owner,
  opening: "100000",
  included: true,
  color: "blue",
  icon: "bank",
  kind: "bank",
};
const food = {
  name: "Makanan",
  kind: "expense",
  color: "rose",
  icon: "cart",
  parent: null,
};
let base: string;
beforeAll(async () => {
  env = await runtime();
  const { db, workspace } = env;
  base = "/api/v1/workspaces/" + workspace;
  await db
    .prepare("INSERT INTO workspaces(id,name) VALUES(?,'Other')")
    .bind(other)
    .run();
  for (const [id, w, role] of [
    [owner, workspace, "owner"],
    [member, workspace, "member"],
    [viewer, workspace, "viewer"],
    [alien, other, "owner"],
  ] as const) {
    const key = secret();
    tokens.set(id, key);
    await db
      .prepare(
        "INSERT INTO members(id,name,workspace,role) VALUES(?,'Test',?,?)",
      )
      .bind(id, w, role)
      .run();
    await db
      .prepare(
        "INSERT INTO sessions(digest,member,expires,created) VALUES(?,?,unixepoch()+900,unixepoch())",
      )
      .bind(hash(key), id)
      .run();
  }
}, 30000);
afterAll(async () => {
  await env?.mf.dispose();
});
function call(
  path: string,
  actor: string | null = owner,
  data?: unknown,
  method = data ? "POST" : "GET",
  key: string = randomUUID(),
  from = origin,
) {
  return env.mf.dispatchFetch(
    "http://localhost" +
      (path.startsWith("/api/") || path === "/health" ? path : base + path),
    {
      method,
      headers: {
        origin: from,
        ...(actor ? { Authorization: "Bearer " + tokens.get(actor) } : {}),
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify(data),
    },
  );
}
async function created(path: string, data: object, actor = owner) {
  const r = await call(path, actor, data);
  expect(r.status).toBe(201);
  return ((await r.json()) as { data: { id: string } }).data.id;
}
test("minimal health, exact browser origins, body limit and unauthenticated access", async () => {
  const health = await call("/health", null);
  expect(await health.json()).toEqual({ status: "ok", version: "local" });
  expect(health.headers.get("cache-control")).toBe("no-store");
  expect(
    (
      await env.mf.dispatchFetch(
        "https://fixture-api.example.workers.dev/health",
      )
    ).status,
  ).toBe(503);
  const wrong = await call(
    "/foundation",
    owner,
    undefined,
    "GET",
    randomUUID(),
    "https://preview.invalid",
  );
  expect(wrong.status).toBe(403);
  expect(wrong.headers.get("Access-Control-Allow-Origin")).toBeNull();
  expect((await call("/foundation", null)).status).toBe(401);
  expect(
    (
      await call("/api/v1/auth/options", null, {
        purpose: "register",
        code: secret(),
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await call("/api/v1/auth/options", null, {
        purpose: "login",
        extra: "x".repeat(33000),
      })
    ).status,
  ).toBe(413);
  expect(
    (
      await env.mf.dispatchFetch("http://localhost/api/v1/auth/options", {
        method: "POST",
        body: "{}",
      })
    ).status,
  ).toBe(403);
});
test("a member cannot change wallets, viewers cannot write, owners cannot assign another owner", async () => {
  expect((await call("/foundation", viewer)).status).toBe(200);
  expect((await call("/wallets", member, account)).status).toBe(403);
  expect((await call("/categories", viewer, food)).status).toBe(403);
  expect(
    (await call("/invitations", member, { role: "member", name: "A" })).status,
  ).toBe(403);
  expect(
    (await call("/invitations", owner, { role: "owner", name: "A" })).status,
  ).toBe(422);
  expect(
    (await call("/wallets", owner, { ...account, workspace: other })).status,
  ).toBe(422);
});
test("foreign workspace, owner, object and parent are rejected without persistence", async () => {
  expect((await call("/foundation", alien)).status).toBe(404);
  const route = "/api/v1/workspaces/" + other + "/categories";
  const foreign = await created(route, food, alien);
  expect(
    (await call("/categories/" + foreign + "/archive", owner, { version: 1 }))
      .status,
  ).toBe(404);
  expect(
    (await call("/categories", owner, { ...food, parent: foreign })).status,
  ).toBe(409);
  expect(
    (await call("/wallets", owner, { ...account, owner: alien })).status,
  ).toBe(409);
  expect(
    await env.db.prepare("SELECT count(*) n FROM wallets").first("n"),
  ).toBe(0);
  expect(
    await env.db
      .prepare("SELECT count(*) n FROM audit WHERE workspace=?")
      .bind(env.workspace)
      .first("n"),
  ).toBe(0);
});
test("concurrent idempotency, stale updates, nonzero archive and audit invariants", async () => {
  const key = randomUUID();
  const send = () => call("/wallets", owner, account, "POST", key);
  const responses = await Promise.all([send(), send()]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(
    await env.db.prepare("SELECT count(*) n FROM wallets").first("n"),
  ).toBe(1);
  expect(
    await env.db
      .prepare("SELECT count(*) n FROM audit WHERE operation=?")
      .bind(key)
      .first("n"),
  ).toBe(1);
  expect(
    (await call("/wallets", owner, { ...account, opening: "99" }, "POST", key))
      .status,
  ).toBe(409);
  const id = await env.db.prepare("SELECT id FROM wallets").first("id");
  const update = {
    name: "New",
    version: 1,
    included: false,
    owner,
    icon: "wallet",
    color: "rose",
    kind: "bank",
  };
  expect((await call("/wallets/" + id, owner, update, "PATCH")).status).toBe(
    200,
  );
  expect((await call("/wallets/" + id, owner, update, "PATCH")).status).toBe(
    412,
  );
  expect(
    (await call("/wallets/" + id + "/archive", owner, { version: 2 })).status,
  ).toBe(409);
  expect(
    (await call("/wallets", owner, { ...account, name: "NEW" })).status,
  ).toBe(409);
  const empty = await created("/wallets", {
    ...account,
    name: "Cash",
    opening: "0",
  });
  expect(
    (await call("/wallets/" + empty + "/archive", owner, { version: 1 }))
      .status,
  ).toBe(200);
});
test("category tree, scope, unique sibling names and confirmed merge", async () => {
  const parent = await created("/categories", food, member);
  expect(
    (await call("/categories", owner, { ...food, name: "makanan" })).status,
  ).toBe(409);
  const child = await created("/categories", { ...food, name: "Buah", parent });
  const target = await created("/categories", {
    ...food,
    name: "Apel",
    parent,
  });
  expect(
    (await call("/categories", owner, { ...food, name: "Apel", parent }))
      .status,
  ).toBe(409);
  expect(
    (await call("/categories", owner, { ...food, parent: child })).status,
  ).toBe(409);
  expect(
    (await call("/categories/" + parent + "/archive", owner, { version: 1 }))
      .status,
  ).toBe(409);
  const data = { version: 1, target, targetVersion: 1 };
  expect(
    (await call("/categories/" + child + "/merge", owner, data)).status,
  ).toBe(422);
  expect(
    (
      await call("/categories/" + child + "/merge", owner, {
        ...data,
        confirm: true,
      })
    ).status,
  ).toBe(200);
  expect(
    await env.db
      .prepare("SELECT merged FROM categories WHERE id=? AND archived=1")
      .bind(child)
      .first("merged"),
  ).toBe(target);
});
test("an audit failure rolls back the wallet insert", async () => {
  await env.db
    .prepare(
      "CREATE TRIGGER block_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END",
    )
    .run();
  try {
    expect(
      (await call("/wallets", owner, { ...account, name: "Rollback" })).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      await env.db
        .prepare("SELECT count(*) n FROM wallets WHERE name='Rollback'")
        .first("n"),
    ).toBe(0);
  } finally {
    await env.db.prepare("DROP TRIGGER block_audit").run();
  }
});
test("a session aging during invite creation rolls back the invitation and audit", async () => {
  const count = () =>
    env.db.prepare("SELECT count(*) n FROM invitations").first("n");
  const before = await count();
  await env.db
    .prepare(
      "CREATE TRIGGER age_session AFTER INSERT ON invitations BEGIN UPDATE sessions SET created=unixepoch()-301 WHERE member=NEW.issuer; END",
    )
    .run();
  try {
    expect(
      (await call("/invitations", owner, { role: "member", name: "Expiry" }))
        .status,
    ).toBe(409);
    expect(await count()).toBe(before);
    expect(
      await env.db
        .prepare(
          "SELECT count(*) n FROM sessions WHERE member=? AND created<unixepoch()-300",
        )
        .bind(owner)
        .first("n"),
    ).toBe(0);
  } finally {
    await env.db.prepare("DROP TRIGGER age_session").run();
  }
});
test("access loss, stale owner and expired sessions", async () => {
  expect(
    (await call("/members/" + viewer + "/disable", owner, {})).status,
  ).toBe(200);
  expect((await call("/foundation", viewer)).status).toBe(401);
  await env.db
    .prepare("UPDATE sessions SET created=unixepoch()-360 WHERE member=?")
    .bind(owner)
    .run();
  expect(
    (await call("/invitations", owner, { role: "member", name: "B" })).status,
  ).toBe(403);
  await env.db
    .prepare("UPDATE sessions SET expires=unixepoch()-1 WHERE member=?")
    .bind(member)
    .run();
  expect((await call("/foundation", member)).status).toBe(401);
});
test("expired invitation and expired challenge fail closed", async () => {
  const url = "/api/v1/auth/options";
  const challenge = await call(url, null, {
    purpose: "register",
    code: env.code,
  });
  expect(challenge.status).toBe(200);
  const { data } = (await challenge.json()) as { data: { handle: string } };
  await env.db.prepare("UPDATE invitations SET expires=unixepoch()-1").run();
  await env.db.prepare("UPDATE challenges SET expires=unixepoch()-1").run();
  expect(
    (
      await call("/api/v1/auth/verify", null, {
        purpose: "register",
        handle: data.handle,
        credential: {
          id: "example",
          rawId: "example",
          type: "public-key",
          response: { clientDataJSON: "e30", attestationObject: "e30" },
          clientExtensionResults: {},
        },
      })
    ).status,
  ).toBe(401);
  expect(
    (await call(url, null, { purpose: "register", code: env.code })).status,
  ).toBe(401);
});
test("API rejects malformed bodies, unsupported content and missing operation IDs", async () => {
  for (const [type, status] of [
    ["text/plain", 415],
    ["application/json", 400],
  ] as const) {
    const r = await env.mf.dispatchFetch(
      "http://localhost/api/v1/auth/options",
      {
        method: "POST",
        headers: { Origin: origin, "Content-Type": type },
        body: "{",
      },
    );
    expect(r.status).toBe(status);
  }
  expect((await call("/wallets", owner, account, "POST", "")).status).toBe(422);
  const foreign = await env.mf.dispatchFetch(
    "http://localhost/api/v1/auth/session",
    { headers: { Origin: "null" } },
  );
  expect(foreign.status).toBe(403);
});
test("rate controls bound repeated invalid local invitations", async () => {
  let result = 0;
  for (let i = 0; i < 81 && result !== 429; i++)
    result = (
      await call("/api/v1/auth/options", null, {
        purpose: "register",
        code: secret(),
      })
    ).status;
  expect(result).toBe(429);
});

test("indexed D1 lookups, session reads and integrity under local load", async () => {
  const [integrity, foreignKeys, plan] = await env.db.batch<
    Record<string, unknown>
  >([
    env.db.prepare("PRAGMA quick_check"),
    env.db.prepare("PRAGMA foreign_key_check"),
    env.db
      .prepare("EXPLAIN QUERY PLAN SELECT * FROM sessions WHERE digest=?")
      .bind("fixture"),
  ]);
  expect(integrity?.results[0]?.quick_check).toBe("ok");
  expect(foreignKeys?.results).toHaveLength(0);
  expect(plan?.results[0]?.detail).toMatch(/INDEX/);
  const times: number[] = [];
  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    const response = await call("/api/v1/auth/session");
    expect(response.status).toBe(200);
    await response.arrayBuffer();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.info("Local session round-trip in ms (wall time only)", {
    samples: times.length,
    p50: times[49]?.toFixed(2),
    p95: times[94]?.toFixed(2),
  });
});
