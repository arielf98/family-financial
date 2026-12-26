import { test, expect, beforeEach, afterEach } from "vitest";
import { randomUUID as uuid } from "node:crypto";
import { runtime, origin, secret, hash } from "./runtime";
import {
  jakartaDate,
  shift,
  type Dashboard,
  type Family,
  type Page,
  type History,
} from "../packages/shared/src";
const today = jakartaDate(new Date()),
  last = shift(today, -1);
const w = uuid(),
  owner = uuid(),
  member = uuid(),
  viewer = uuid(),
  other = uuid(),
  foreign = uuid(),
  a = uuid(),
  b = uuid(),
  food = uuid(),
  salary = uuid(),
  parent = uuid(),
  outside = uuid();
const tokens = {
  [owner]: secret(),
  [member]: secret(),
  [viewer]: secret(),
  [foreign]: secret(),
};
let env: Awaited<ReturnType<typeof runtime>>;
beforeEach(async () => {
  env = await runtime(undefined, async (db) => {
    await db.batch([
      db
        .prepare(
          "INSERT INTO workspaces(id,name) VALUES(?,'Family'),(?,'Other')",
        )
        .bind(w, other),
      ...[
        [owner, w, "owner"],
        [member, w, "member"],
        [viewer, w, "viewer"],
        [foreign, other, "owner"],
      ].flatMap(([user, workspace, role]) => [
        db
          .prepare(
            "INSERT INTO members(id,name,workspace,role) VALUES (?,'User',?,?)",
          )
          .bind(user, workspace, role),
        db
          .prepare(
            "INSERT INTO sessions VALUES (?,?,unixepoch()+900,unixepoch())",
          )
          .bind(hash(tokens[user!]!), user),
      ]),
      ...[
        [a, w, owner, 1000000],
        [b, w, owner, 200000],
        [outside, other, foreign, 1234],
      ].map(([wallet, workspace, user, amount]) =>
        db
          .prepare(
            "INSERT INTO wallets(id,workspace,name,normalized,kind,color,icon,owner,included,opening,opened) VALUES(?,?,'wallet',?,'bank','blue','bank',?,1,?,?)",
          )
          .bind(wallet, workspace, wallet, user, amount, last),
      ),
      ...[
        [parent, "expense", null],
        [food, "expense", parent],
        [salary, "income", null],
      ].map(([id, kind, root]) =>
        db
          .prepare(
            "INSERT INTO categories(id,workspace,name,normalized,kind,color,icon,parent) VALUES(?,?,'category',?,?,'blue','cart',?)",
          )
          .bind(id, w, id, kind, root),
      ),
    ]);
  });
});
afterEach(async () => {
  await env?.mf.dispose();
});
const tx = "/transactions";
async function call(
  path: string,
  data?: unknown,
  actor: string = owner,
  key: string = uuid(),
  method = data ? "POST" : "GET",
) {
  const response = await env.mf.dispatchFetch(
    "http://localhost/api/v1/workspaces/" + w + path,
    {
      method,
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Authorization: "Bearer " + tokens[actor],
        "Idempotency-Key": key,
      },
      body: JSON.stringify(data),
    },
  );
  return {
    status: response.status,
    ...((await response.json()) as {
      data: { id: string };
      error?: { code: string };
    }),
  };
}
async function read<T>(path: string, data?: unknown): Promise<T> {
  const r = await call(path, data);
  expect(r.status, r.error?.code).toBe(200);
  return r.data as T;
}
const dashboard = (day = today) =>
  read<Dashboard>("/dashboard?from=" + day + "&to=" + day);
async function balances() {
  const family = await read<Family>("/foundation");
  return [a, b].map(
    (id) => family.wallets.find((wallet) => wallet.id === id)?.balance,
  );
}
const transfer = {
  kind: "transfer",
  day: today,
  amount: "300000",
  wallet: a,
  destination: b,
};
const expense = {
  kind: "expense",
  day: today,
  amount: "100000",
  wallet: a,
  category: food,
};
const income = {
  kind: "income",
  day: today,
  amount: "600000",
  wallet: b,
  category: salary,
};
async function post(payload: object, actor = owner) {
  const r = await call(tx, payload, actor);
  expect(r.status, r.error?.code).toBe(201);
  return r.data.id;
}
test("upgrade preserves each opening exactly once. Transfer changes neither total nor income nor expenses", async () => {
  expect(
    await env.db.prepare("SELECT sum(opening) AS n FROM wallets").first("n"),
  ).toBe(0);
  expect(await balances()).toEqual(["1000000", "200000"]);
  const initial = await dashboard(last);
  expect(initial.periodEnd).toBe("1200000");
  expect(initial.summary.income).toBe("0");
  await post(transfer);
  expect(await balances()).toEqual(["700000", "500000"]);
  const result = await dashboard();
  expect(result.current).toBe("1200000");
  expect(result.summary).toEqual({
    flow: "0",
    income: "0",
    expenses: "0",
    savingsBps: null,
  });
  expect(
    (await call("/wallets/" + a + "/archive", { version: 1 })).error?.code,
  ).toBe("NON_ZERO");
});
test("fee, partial refund, category grouping and civil dates match the independent fixture", async () => {
  const first = await post({ ...transfer, fee: "2500" });
  const original = await post(expense);
  const refund = await post({
    kind: "refund",
    related: original,
    wallet: a,
    amount: "20000",
    day: today,
  });
  expect(await balances()).toEqual(["617500", "500000"]);
  const result = await dashboard();
  expect(result.summary).toEqual({
    income: "0",
    expenses: "82500",
    flow: "-82500",
    savingsBps: null,
  });
  expect(result.spending).toEqual([
    { category: parent, amount: "80000" },
    { category: null, amount: "2500" },
  ]);
  expect((await dashboard(last)).periodEnd).toBe("1200000");
  expect(
    (await call(tx + "/" + original + "/void", { version: 1 })).error?.code,
  ).toBe("HAS_REFUND");
  expect((await call(tx + "/" + refund + "/void", { version: 1 })).status).toBe(
    200,
  );
  expect((await call(tx + "/" + first + "/void", { version: 1 })).status).toBe(
    200,
  );
  expect(await balances()).toEqual(["900000", "200000"]);
  expect((await dashboard()).summary.expenses).toBe("100000");
});
test("atomic fee replacement, owner correction, stale writes, linked immutable history", async () => {
  const record = await post({ ...transfer, fee: "5000" }, member);
  const update = {
    ...transfer,
    wallet: b,
    destination: a,
    amount: "100000",
    version: 1,
    fee: "100",
  };
  const changed = await call(tx + "/" + record, update, owner, uuid(), "PATCH");
  expect(changed.status).toBe(200);
  expect(await balances()).toEqual(["1100000", "99900"]);
  expect(
    (await call(tx + "/" + record, update, owner, uuid(), "PATCH")).status,
  ).toBe(412);
  const history = await read<History>(tx + "/" + changed.data.id + "/history");
  expect(history.versions.map((x) => x.status)).toEqual(["posted", "voided"]);
  expect(history.versions[0]?.creator).toBe(member);
  const fee = (await dashboard()).recent.find((x) => x.kind === "fee")!;
  expect((await call(tx + "/" + fee.id + "/void", { version: 1 })).status).toBe(
    409,
  );
  expect(
    (await call(tx + "/" + changed.data.id + "/void", { version: 1 })).status,
  ).toBe(200);
  expect(await balances()).toEqual(["1000000", "200000"]);
});
test("same key race is exactly-once, a different payload conflicts and intentional duplicates require confirmation", async () => {
  const key = uuid(),
    both = await Promise.all([
      call(tx, income, owner, key),
      call(tx, income, owner, key),
    ]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(both[0]?.data.id).toBe(both[1]?.data.id);
  expect((await call(tx, expense, owner, key)).error?.code).toBe("KEY_REUSED");
  expect((await call(tx, income)).error?.code).toBe("POSSIBLE_DUPLICATE");
  await post({ ...income, confirmDuplicate: true });
  expect(await balances()).toEqual(["1000000", "1400000"]);
});
test("concurrent refund claims cannot exceed an expense", async () => {
  const related = await post(expense);
  const refund = {
    related,
    amount: "60000",
    day: today,
    kind: "refund",
    wallet: a,
  };
  const results = await Promise.all(
    ["One", "Two"].map((description) => call(tx, { ...refund, description })),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect((await call(tx, refund)).error?.code).toBe("REFUND_LIMIT");
  expect((await dashboard()).summary.expenses).toBe("40000");
});
test("lost authorizations, invalid IDs, dates and closed months fail safely", async () => {
  const entry = await post(expense);
  expect(
    (await call(tx + "/" + entry + "/void", { version: 1 }, member)).status,
  ).toBe(403);
  expect((await call(tx, income, viewer)).status).toBe(403);
  expect((await call(tx + "/" + entry, undefined, foreign)).status).toBe(404);
  for (const extra of [
    { wallet: outside },
    { member: foreign },
    { day: shift(today, 1) },
    { category: salary },
    { kind: "opening" },
    { amount: "0" },
  ]) {
    expect((await call(tx, { ...expense, ...extra })).status).toBe(422);
  }
  await env.db
    .prepare("INSERT INTO financial_periods VALUES(?,?,1)")
    .bind(w, today.slice(0, 7))
    .run();
  expect((await call(tx, income)).error?.code).toBe("PERIOD_CLOSED");
  expect(
    (await call(tx + "/" + entry + "/void", { version: 1 })).error?.code,
  ).toBe("PERIOD_CLOSED");
  expect(await balances()).toEqual(["900000", "200000"]);
});
test("injected failure on the second row rolls back transfer, fee, revision and audit", async () => {
  await env.db
    .prepare(
      "CREATE TRIGGER stop_fee BEFORE INSERT ON transactions WHEN NEW.kind='fee' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
    )
    .run();
  const key = uuid();
  expect((await call(tx, { ...transfer, fee: "1" }, owner, key)).status).toBe(
    503,
  );
  expect(await balances()).toEqual(["1000000", "200000"]);
  expect(
    await env.db
      .prepare("SELECT count(*) n FROM audit WHERE operation=?")
      .bind(key)
      .first("n"),
  ).toBe(0);
  expect(
    await env.db
      .prepare("SELECT revision FROM workspaces WHERE id=?")
      .bind(w)
      .first("revision"),
  ).toBe(0);
  await env.db.prepare("DROP TRIGGER stop_fee").run();
  expect((await call(tx, { ...transfer, fee: "1" }, owner, key)).status).toBe(
    201,
  );
  expect(await balances()).toEqual(["699999", "500000"]);
});
test("overdraft guard, cursor pagination and private literal search", async () => {
  const big = { ...expense, amount: "1200000", merchant: "A%_B", tags: "kids" };
  expect((await call(tx, big)).error?.code).toBe("OVERDRAFT");
  await post({ ...big, confirmOverdraft: true, notes: "Check cash count" });
  await post(income);
  const filters = { from: today, to: today, limit: 1 };
  const first = await read<Page>(tx + "/search", filters);
  const second = await read<Page>(tx + "/search", {
    ...filters,
    cursor: first.next,
  });
  expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  expect(second.next).toBeNull();
  const match = await read<Page>(tx + "/search", {
    ...filters,
    q: "%_",
    tag: "kids",
    category: parent,
  });
  expect(match.items[0]?.amount).toBe("1200000");
  expect((await dashboard()).summary.savingsBps).toBe("-10000");
});
test("draft, pending, rejected and voided never affect posted reports. Large sums stay exact", async () => {
  for (const status of ["draft", "pending_review", "rejected", "voided"]) {
    await env.db
      .prepare(
        "INSERT INTO transactions(id,workspace,day,kind,category,amount,member,creator,created,wallet,status) VALUES(?,?,?,'income',?,1,?,?,1,?,?)",
      )
      .bind(uuid(), w, today, salary, member, member, b, status)
      .run();
  }
  expect((await dashboard()).summary.income).toBe("0");
  await env.db
    .prepare(
      `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<9010)
 INSERT INTO transactions(id,workspace,day,kind,category,amount,member,creator,created,wallet)
 SELECT 'synthetic-'||n,?,?,'income',?,999999999999,?,?,1,? FROM seq`,
    )
    .bind(w, today, salary, owner, owner, b)
    .run();
  const sum = 9010n * 999999999999n;
  expect((await dashboard()).summary.income).toBe(String(sum));
  expect((await balances())[1]).toBe(String(sum + 200000n));
});

test("independent running totals for mixed transfers, spending, income and refunds", async () => {
  let left = 1000000,
    right = 200000,
    revenue = 0,
    cost = 0;
  for (let i = 1; i <= 8; i++) {
    const gross = 18781 * i,
      spent = 1553 * i,
      returned = 813 * i,
      fee = i % 3,
      move = 8901 * i;
    await post({ ...income, amount: String(gross) });
    right += gross;
    revenue += gross;
    await post({
      ...transfer,
      wallet: b,
      destination: a,
      amount: String(move),
      fee: String(fee),
    });
    right -= move + fee;
    left += move;
    cost += fee;
    const related = await post({ ...expense, amount: String(spent) });
    left -= spent;
    cost += spent;
    await post({
      kind: "refund",
      related,
      wallet: b,
      amount: String(returned),
      day: today,
    });
    right += returned;
    cost -= returned;
    expect(await balances()).toEqual([String(left), String(right)]);
    const result = await dashboard();
    expect(result.current).toBe(String(left + right));
    expect(result.summary).toMatchObject({
      income: String(revenue),
      expenses: String(cost),
      flow: String(revenue - cost),
    });
    expect(
      result.spending.reduce((sum, item) => sum + Number(item.amount), 0),
    ).toBe(cost);
  }
});
test("review scope, refund ownership, private suggestions and disabled sessions", async () => {
  const entry = await post({ ...expense, description: "Owner purchase" });
  const query = { from: today, to: today };
  expect((await call(tx + "/search", query, viewer)).status).toBe(200);
  expect(
    (await call(tx + "/" + entry + "/history", undefined, viewer)).status,
  ).toBe(403);
  expect(
    (await call(tx + "/" + entry + "/history", undefined, member)).status,
  ).toBe(403);
  expect(
    (await call(tx + "/suggestions?kind=expense", undefined, member)).data,
  ).toEqual([]);
  expect((await call(tx + "/suggestions?kind=expense")).data).toEqual([
    { category: food, uses: 1, sample: "Owner purchase", merchant: "" },
  ]);
  const refund = {
    kind: "refund",
    amount: "51",
    day: today,
    wallet: a,
    related: entry,
  };
  expect((await call(tx, refund, member)).status).toBe(403);
  const own = await post({ ...expense, amount: "5000" }, member);
  expect(
    (await call(tx + "/" + own + "/history", undefined, member)).status,
  ).toBe(200);
  const r = await post({ ...refund, related: own }, member);
  expect(
    (
      await call(
        tx + "/" + r,
        { ...refund, version: 1 },
        owner,
        uuid(),
        "PATCH",
      )
    ).error?.code,
  ).toBe("INVALID_REFUND");
  await env.db
    .prepare("UPDATE members SET disabled=1 WHERE id=?")
    .bind(member)
    .run();
  expect((await call(tx, income, member)).status).toBe(401);
  expect((await call(tx + "/" + own, undefined, member)).status).toBe(401);
  expect((await dashboard()).current).toBe("1095051");
});
test("recheck current role and active session inside the same commit", async () => {
  await env.db
    .prepare(
      "CREATE TRIGGER simulate_disable AFTER UPDATE OF revision ON workspaces BEGIN UPDATE members SET disabled=1 WHERE role='owner'; END",
    )
    .run();
  expect((await call(tx, expense)).status).toBe(409);
  expect(await balances()).toEqual(["1000000", "200000"]);
  expect(
    await env.db
      .prepare("SELECT count(*) n FROM audit WHERE action LIKE 'transaction-%'")
      .first("n"),
  ).toBe(0);
});
test("simultaneous corrections cannot both replace an original, and a backdate cannot change a later closed balance", async () => {
  const entry = await post(income);
  const changes = await Promise.all(
    ["1", "2"].map((amount) =>
      call(
        tx + "/" + entry,
        { ...income, amount, version: 1 },
        owner,
        uuid(),
        "PATCH",
      ),
    ),
  );
  expect(changes.filter((x) => x.status === 200)).toHaveLength(1);
  expect(changes.some((x) => [409, 412].includes(x.status))).toBe(true);
  const only = (await dashboard()).summary.income;
  expect(["1", "2"]).toContain(only);
  await env.db
    .prepare("INSERT INTO financial_periods VALUES(?,?,1)")
    .bind(w, today.slice(0, 7))
    .run();
  expect(
    (await call(tx, { ...expense, day: shift(today, -45) })).error?.code,
  ).toBe("PERIOD_CLOSED");
  expect((await dashboard()).current).toBe(String(1200000 + Number(only)));
});

test("refund in a later period preserves earlier balances and never turns into income", async () => {
  const original = await post({ ...expense, day: last });
  const refund = {
    kind: "refund",
    related: original,
    wallet: b,
    day: today,
    amount: "30000",
  };
  const first = await post(refund);
  const correction = await call(
    tx + "/" + first,
    { ...refund, amount: "40000", version: 1 },
    owner,
    uuid(),
    "PATCH",
  );
  expect(correction.status).toBe(200);
  const yesterday = await dashboard(last);
  expect(yesterday.periodEnd).toBe("1100000");
  expect(yesterday.current).toBe("1140000");
  expect(yesterday.summary).toEqual({
    income: "0",
    expenses: "100000",
    flow: "-100000",
    savingsBps: null,
  });
  const now = await dashboard();
  expect(now.summary).toEqual({
    income: "0",
    expenses: "-40000",
    flow: "40000",
    savingsBps: null,
  });
  expect(now.spending).toEqual([{ category: parent, amount: "-40000" }]);
  expect(await balances()).toEqual(["900000", "240000"]);
  await post({ ...refund, amount: "60000" });
  expect((await call(tx, { ...refund, amount: "1" })).error?.code).toBe(
    "REFUND_LIMIT",
  );
  expect((await dashboard()).current).toBe("1200000");
});

import {
  canonicalChunk,
  chunkSize,
  type CsvRow,
  type Review,
  type Analysis,
} from "../packages/shared/src";
const row = (line: number, ref = ""): CsvRow => ({
  day: today,
  kind: "expense",
  category: food,
  amount: "101",
  description: "Item " + line,
  merchant: "Market",
  reference: ref,
  line,
});
async function prepareImport(rows: CsvRow[], actor = owner) {
  const manifest: string[] = [];
  for (let i = 0; i < rows.length; i += chunkSize)
    manifest.push(hash(canonicalChunk(rows.slice(i, i + chunkSize))));
  const id = uuid(),
    meta = {
      id,
      manifest,
      total: rows.length,
      expected: rows.length,
      wallet: a,
      filename: "demo.csv",
    };
  const r = await call("/imports", meta, actor);
  expect(r.status, r.error?.code).toBe(200);
  const url = "/imports/" + id;
  const stage = async (offset = 0) =>
    call(
      url + "/chunks",
      { offset, rows: rows.slice(offset, offset + chunkSize) },
      actor,
    );
  const action = async (reverse = false, more = {}, key = uuid()) => {
    const v = await read<Review>(url);
    return call(
      url + (reverse ? "/reverse" : "/confirm"),
      {
        revision: v.revision,
        confirm: true,
        ...(reverse ? {} : { exclude: [] }),
        ...more,
      },
      owner,
      key,
    );
  };
  return { url, meta, stage, action };
}
test("chunk retry, complete manifest, owner export and exact reversal after interruption", async () => {
  const rows = Array.from({ length: 11 }, (_, i) => row(i + 1));
  const { url, stage, action, meta } = await prepareImport(rows, member);
  expect((await call("/imports", meta, member)).status).toBe(200);
  expect((await call("/imports", { ...meta, wallet: b }, member)).status).toBe(
    409,
  );
  expect((await call(url, undefined, viewer)).status).toBe(403);
  expect(
    (await call(url + "/chunks", { offset: 0, rows: rows.slice(1) }, member))
      .status,
  ).toBe(409);
  expect((await stage()).status).toBe(200);
  expect((await stage()).status).toBe(200);
  expect((await action()).status).toBe(409);
  expect(await balances()).toEqual(["1000000", "200000"]);
  expect((await stage(10)).status).toBe(200);
  const key = uuid(),
    cmd = { confirm: true, revision: 0, exclude: [1] };
  for (let i = 0; i < 2; i++)
    expect((await call(url + "/confirm", cmd, member, key)).status).toBe(200);
  expect(await balances()).toEqual(["998990", "200000"]);
  const f = { from: today, to: today, source: "csv" };
  expect((await call(tx + "/export", f, member)).status).toBe(403);
  expect((await read<Page>(tx + "/export", f)).items).toHaveLength(10);
  expect(
    (await call(url + "/reverse", { confirm: true, revision: 1 }, member))
      .status,
  ).toBe(403);
  await post(expense);
  expect((await action(true)).status).toBe(200);
  expect((await action(true)).status).toBe(409);
  expect(await balances()).toEqual(["900000", "200000"]);
});
test("duplicate references, possible duplicates, stale preview and dependent edits", async () => {
  const { action, stage, url } = await prepareImport([
    row(1, "same"),
    row(2, "same"),
    { ...row(3), description: "Item 1" },
  ]);
  await stage();
  expect((await read<Review>(url)).rows.map((r) => r.duplicate)).toEqual([
    0, 1, 1,
  ]);
  expect((await action()).error?.code).toBe("REFERENCE_USED");
  expect((await action(false, { exclude: [2] })).error?.code).toBe(
    "POSSIBLE_DUPLICATE",
  );
  await post(income);
  expect((await action(false, { revision: 0 })).error?.code).toBe(
    "STALE_PREVIEW",
  );
  expect(
    (await action(false, { exclude: [2], acceptDuplicates: true })).status,
  ).toBe(200);
  const first = (
    await read<Page>(tx + "/search", { from: today, to: today, source: "csv" })
  ).items.find((r) => !r.reference)!;
  expect(
    (
      await call(
        tx + "/" + first.id,
        { ...expense, version: 1 },
        owner,
        uuid(),
        "PATCH",
      )
    ).status,
  ).toBe(200);
  expect((await action(true)).error?.code).toBe("REVERSAL_BLOCKED");
  const another = await prepareImport([row(1, "same")]);
  await another.stage();
  expect((await another.action()).status).toBe(409);
});
test("atomic publish failure, retry and closed-period reversal", async () => {
  const { action, stage } = await prepareImport([row(1), row(2)]);
  await stage();
  await env.db
    .prepare(
      "CREATE TRIGGER stop_publish BEFORE INSERT ON transactions WHEN NEW.description='Item 2' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
    )
    .run();
  expect((await action()).status).toBe(503);
  expect(await balances()).toEqual(["1000000", "200000"]);
  await env.db.prepare("DROP TRIGGER stop_publish").run();
  expect((await action()).status).toBe(200);
  await env.db
    .prepare("INSERT INTO financial_periods VALUES(?,?,1)")
    .bind(w, today.slice(0, 7))
    .run();
  expect((await action(true)).error?.code).toBe("PERIOD_CLOSED");
  expect(await balances()).toEqual(["999798", "200000"]);
});
test("freshness loss during import reversal rolls back all rows and receipts", async () => {
  const { action, stage } = await prepareImport([row(1), row(2)]);
  await stage();
  expect((await action()).status).toBe(200);
  await env.db
    .prepare(
      "CREATE TRIGGER age_reverse AFTER UPDATE OF revision ON workspaces BEGIN UPDATE sessions SET created=unixepoch()-301; END",
    )
    .run();
  expect((await action(true)).status).toBe(409);
  expect(await balances()).toEqual(["999798", "200000"]);
  expect(
    await env.db
      .prepare("SELECT count(*) n FROM audit WHERE action='import-reverse'")
      .first("n"),
  ).toBe(0);
  await env.db.prepare("DROP TRIGGER age_reverse").run();
  expect((await action(true)).status).toBe(200);
  expect(await balances()).toEqual(["1000000", "200000"]);
});
test("export with revoked authority at the final read returns no data", async () => {
  await post(expense);
  await env.db
    .prepare(
      "CREATE TRIGGER revoke_export AFTER INSERT ON audit WHEN NEW.action='export' BEGIN UPDATE members SET disabled=1 WHERE role='owner'; END",
    )
    .run();
  const result = await call(tx + "/export", { from: today, to: today });
  expect(result.status).toBe(409);
  expect(result.data).toBeUndefined();
});
test("maximum file stages in bounded chunks and commits once using indexes", async () => {
  const { action, stage, url } = await prepareImport(
    Array.from({ length: 300 }, (_, i) => row(i + 1, "ref-" + i)),
  );
  for (let i = 0; i < 300; i += 10) expect((await stage(i)).status).toBe(200);
  const { revision, rows } = await read<Review>(url);
  expect(rows).toHaveLength(300);
  const start = performance.now();
  const result = await call(url + "/confirm", {
    confirm: true,
    exclude: [],
    revision,
  });
  console.log(
    "Local 300-row finalization wall ms",
    Math.round(performance.now() - start),
  );
  expect(result.status, result.error?.code).toBe(200);
  expect(await balances()).toEqual(["969700", "200000"]);
  const plan = await env.db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM transactions WHERE workspace=? AND wallet=? AND reference=? AND status='posted'",
    )
    .bind(w, a, "ref-1")
    .all();
  expect(JSON.stringify(plan.results)).toContain("tx_reference");
  expect((await action(true)).status).toBe(200);
  expect(await balances()).toEqual(["1000000", "200000"]);
}, 20000);
test("analytics reconciles grouped totals, trends, exact drill-down and prior balance", async () => {
  await post({ ...income, recurrence: "regular" });
  const related = await post({
    ...expense,
    merchant: "Food",
    classification: "needs",
  });
  await post({
    kind: "refund",
    related,
    wallet: b,
    amount: "15000",
    day: today,
  });
  await post({ ...transfer, fee: "1000" });
  const url = "/analytics?from=" + last + "&to=" + today;
  for (const dimension of [
    "category",
    "subcategory",
    "wallet",
    "merchant",
    "classification",
    "member",
  ]) {
    const result = await read<Analysis>(
      url + "&interval=day&metric=expenses&dimension=" + dimension,
    );
    expect(result.points.map((p) => p.balance)).toEqual(["1200000", "1714000"]);
    expect(result.current).toEqual((await dashboard()).summary);
    expect(result.groups.reduce((s, g) => s + BigInt(g.amount), 0n)).toBe(
      86000n,
    );
    for (const g of result.groups) {
      const { items } = await read<Page>(tx + "/search", {
        from: last,
        to: today,
        dimension,
        group: g.key,
        metric: "expenses",
      });
      expect(
        items.reduce(
          (s, t) => s + BigInt(t.amount) * (t.kind === "refund" ? -1n : 1n),
          0n,
        ),
      ).toBe(BigInt(g.amount));
    }
  }
  for (const interval of ["week", "month", "year"]) {
    const result = await read<Analysis>(
      url + "&interval=" + interval + "&metric=income&dimension=recurrence",
    );
    expect(result.groups).toEqual([{ key: "regular", amount: "600000" }]);
    expect(result.points.at(-1)?.balance).toBe("1714000");
  }
});

test("import authorization, revived upload, excluded row bounds and revocation", async () => {
  const rows = [row(1)];
  const { stage, url, meta, action } = await prepareImport(rows, member);
  expect(
    (await call("/imports", { ...meta, id: uuid() }, member)).data.id,
  ).toBe(meta.id);
  expect(
    (await call("/imports", { ...meta, id: uuid(), wallet: outside })).status,
  ).toBe(422);
  expect(
    (await call("/imports", { ...meta, filename: "../bank.csv" })).status,
  ).toBe(422);
  expect((await call("/imports", meta, viewer)).status).toBe(403);
  expect((await call(url, undefined, foreign)).status).toBe(404);
  expect((await call(url + "/chunks", { offset: 0, rows }, owner)).status).toBe(
    409,
  );
  await stage();
  expect((await action(false, { exclude: [2] })).status).toBe(422);
  await env.db
    .prepare("UPDATE members SET disabled=1 WHERE id=?")
    .bind(member)
    .run();
  expect((await action()).error?.code).toBe("IMPORT_STATE");
  expect((await call(url, undefined, member)).status).toBe(401);
  expect(await balances()).toEqual(["1000000", "200000"]);
});
test("concurrent confirmation is durable and linked refunds prevent reversal", async () => {
  const { stage, url, action } = await prepareImport([row(1)]);
  await stage();
  const key = uuid(),
    command = { revision: 0, confirm: true, exclude: [] };
  const both = await Promise.all([
    call(url + "/confirm", command, owner, key),
    call(url + "/confirm", command, owner, key),
  ]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  expect(
    (await call(url + "/confirm", { ...command, notes: "changed" }, owner, key))
      .error?.code,
  ).toBe("KEY_REUSED");
  const original = (
    await read<Page>(tx + "/search", { from: today, to: today, source: "csv" })
  ).items[0]!;
  const events = (await read<History>(tx + "/" + original.id + "/history"))
    .events;
  expect(events[0]?.action).toBe("import-confirm");
  await post({
    kind: "refund",
    related: original.id,
    wallet: a,
    amount: "1",
    day: today,
  });
  expect((await action(true)).error?.code).toBe("REVERSAL_BLOCKED");
  expect(await balances()).toEqual(["999900", "200000"]);
});
test("review enforces overdraft, reference checks and fresh owner requirement", async () => {
  const { stage, action } = await prepareImport([
    { ...row(1), amount: "1000001" },
  ]);
  await stage();
  expect((await action()).error?.code).toBe("OVERDRAFT");
  expect((await action(false, { confirmOverdraft: true })).error?.code).toBe(
    "OVERDRAFT",
  );
  expect(
    (await action(false, { confirmOverdraft: true, notes: "Verify" })).status,
  ).toBe(200);
  await env.db
    .prepare("UPDATE sessions SET created=unixepoch()-400 WHERE member=?")
    .bind(owner)
    .run();
  expect((await action(true)).status).toBe(403);
  expect((await call(tx + "/export", { from: today, to: today })).status).toBe(
    403,
  );
  expect(await balances()).toEqual(["-1", "200000"]);
});

import { bounds, type Monthly } from "../packages/shared/src/planning";
const currentMonth = today.slice(0, 7),
  past = bounds(last.slice(0, 7)).previous,
  older = bounds(past).previous;
const planning = "/planning";
const monthReport = (m = currentMonth) =>
  read<Monthly>(planning + "?month=" + m);
const submitPlan = async (
  input: object,
  month = currentMonth,
  actor = owner,
  key = uuid(),
) =>
  call(
    planning,
    { revision: (await monthReport(month)).revision, month, ...input },
    actor,
    key,
  );
const closing = {
  action: "close",
  confirm: true,
  transactions: true,
  flow: true,
  budgets: true,
  savings: true,
  notes: true,
};
const reopening = {
  action: "reopen",
  reason: "Audited correction",
  confirm: true,
};
const budget = {
  action: "budget",
  overall: "200000",
  items: [
    { category: parent, amount: "150000" },
    { category: food, amount: "100000" },
  ],
};
const goalInput = {
  action: "goal",
  name: "Tuition",
  description: "Semester",
  target: "500000",
  monthly: "25000",
  due: shift(today, 30),
  wallet: b,
};
const note = { action: "note", message: "Reviewed all totals" };
test("budget parent rollup includes refunds, overall includes fees, copy and role enforcement", async () => {
  expect((await submitPlan(budget, past, member)).status).toBe(403);
  expect((await submitPlan(budget, past)).status).toBe(200);
  expect((await submitPlan({ action: "copy", confirm: true })).status).toBe(
    200,
  );
  const related = await post(expense);
  await post({ ...transfer, fee: "2500" });
  await post({
    kind: "refund",
    related,
    amount: "20000",
    day: today,
    wallet: a,
  });
  const r = await monthReport();
  expect(r.current.expenses).toBe("82500");
  expect(r.allocated).toBe("150000");
  expect(r.overall).toBe("200000");
  expect(r.groups.map((g) => g.used)).toEqual(["80000", "80000"]);
  expect(
    (
      await submitPlan({
        ...budget,
        items: [...budget.items, { category: salary, amount: "1" }],
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await submitPlan({
        ...budget,
        items: [{ category: outside, amount: "123" }],
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await submitPlan({
        ...budget,
        items: [
          { category: parent, amount: "10" },
          { category: food, amount: "11" },
        ],
      })
    ).status,
  ).toBe(409);
  expect((await monthReport()).allocated).toBe("150000");
});
test("goal transfers are unique, protected, replay safe and never change income or consumption", async () => {
  const goal = (await submitPlan(goalInput)).data.id;
  const link = await post(transfer, member);
  const allocation = {
    action: "allocate",
    amount: transfer.amount,
    day: today,
    goal,
    release: false,
    transfer: link,
  };
  const key = uuid(),
    input = {
      ...allocation,
      month: currentMonth,
      revision: (await monthReport()).revision,
    };
  for (let i = 0; i < 2; i++)
    expect((await call(planning, input, member, key)).status).toBe(200);
  expect((await submitPlan(allocation)).error?.code).toBe("INVALID_TRANSFER");
  expect((await submitPlan({ ...allocation, goal: outside })).status).toBe(404);
  expect(
    (await call(tx + "/" + link + "/void", { version: 1 })).error?.code,
  ).toBe("GOAL_LINK");
  expect(
    (
      await submitPlan({
        ...allocation,
        amount: "300001",
        release: true,
        transfer: null,
      })
    ).error?.code,
  ).toBe("INSUFFICIENT_GOAL");
  expect(
    (
      await submitPlan({
        ...allocation,
        amount: "10000",
        release: true,
        transfer: null,
      })
    ).status,
  ).toBe(200);
  const report = await monthReport();
  expect(report.goals[0]?.allocated).toBe("290000");
  expect(report.current).toEqual({
    income: "0",
    expenses: "0",
    flow: "0",
    savingsBps: null,
  });
  expect(await balances()).toEqual(["700000", "500000"]);
  expect(
    (await read<{ items: unknown[] }>("/goals/" + goal + "/entries")).items,
  ).toHaveLength(2);
  expect(
    (await submitPlan({ ...allocation, transfer: null }, currentMonth, viewer))
      .status,
  ).toBe(403);
});
test("reconciliation mismatch, stale review, immutable snapshot, locks, ordered reclose and audit", async () => {
  const day = bounds(past).from;
  const record = await post({ ...income, day });
  expect((await submitPlan(note, past, member)).status).toBe(200);
  const v = await monthReport(past);
  expect(v.wallets.find((r) => r.id === b)?.balance).toBe("600000");
  for (const r of v.wallets)
    await submitPlan(
      { action: "reconcile", wallet: r.id, observed: r.balance },
      past,
      member,
    );
  await submitPlan(
    { action: "reconcile", wallet: b, observed: "599999" },
    past,
  );
  expect((await submitPlan(closing, past)).error?.code).toBe(
    "INCOMPLETE_REVIEW",
  );
  await submitPlan(
    { action: "reconcile", wallet: b, observed: "600000" },
    past,
  );
  expect(
    (await submitPlan({ ...closing, revision: v.revision }, past)).status,
  ).toBe(412);
  expect((await submitPlan(closing, past, member)).status).toBe(403);
  expect((await submitPlan({ ...closing, notes: false }, past)).status).toBe(
    422,
  );
  expect((await submitPlan(closing, past)).status).toBe(200);
  const closed = await monthReport(past);
  expect(closed.closed).toBe(true);
  expect(closed.current.income).toBe("600000");
  expect((await submitPlan(budget, past)).error?.code).toBe("PERIOD_CLOSED");
  expect((await submitPlan(goalInput, older)).error?.code).toBe(
    "PERIOD_CLOSED",
  );
  expect(
    (await call(tx + "/" + record + "/void", { version: 1 })).error?.code,
  ).toBe("PERIOD_CLOSED");
  expect((await submitPlan({ ...reopening, reason: " " }, past)).status).toBe(
    422,
  );
  expect((await submitPlan(reopening, past)).status).toBe(200);
  await submitPlan({ action: "note", message: "New note" }, past);
  expect((await submitPlan(closing, past)).status).toBe(200);
  const snapshots = await read<{ revision: number }[]>(
    planning + "/history?month=" + past,
  );
  expect(snapshots).toHaveLength(2);
  expect(
    (
      await read<Monthly>(
        planning + "/history/" + closed.version + "?month=" + past,
      )
    ).notes,
  ).toHaveLength(1);
  expect((await monthReport(past)).notes).toHaveLength(2);
  expect(
    await env.db
      .prepare("SELECT count(*) AS n FROM audit WHERE action='planning-reopen'")
      .first("n"),
  ).toBe(1);
});
test("close races, pending import review and authorized discard", async () => {
  const day = bounds(past).from;
  const { url, stage } = await prepareImport([{ ...row(1), day }]);
  await stage();
  await submitPlan(note, past);
  expect((await submitPlan(closing, past)).error?.code).toBe("PENDING_REVIEW");
  expect(
    (
      await submitPlan(
        { action: "discard", batch: url.split("/").at(-1), confirm: true },
        past,
        member,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await submitPlan(
        { action: "discard", batch: url.split("/").at(-1), confirm: true },
        past,
      )
    ).status,
  ).toBe(200);
  const revision = (await monthReport(past)).revision;
  const [close, write] = await Promise.all([
    call(planning, { ...closing, month: past, revision }),
    call(tx, { ...income, day }),
  ]);
  expect(
    [close.status, write.status].filter((n) => [200, 201].includes(n)),
  ).toHaveLength(1);
  const after = await monthReport(past);
  expect(after.closed).toBe(close.status === 200);
  expect(after.current.income).toBe(write.status === 201 ? "600000" : "0");
});
test("reopen newest first and require fresh verification", async () => {
  for (const m of [older, past]) {
    await submitPlan(note, m);
    expect((await submitPlan(closing, m)).status).toBe(200);
  }
  expect((await submitPlan(reopening, older)).error?.code).toBe("REOPEN_ORDER");
  for (const m of [past, older])
    expect((await submitPlan(reopening, m)).status).toBe(200);
  expect((await submitPlan(closing, past)).error?.code).toBe("RECLOSE_ORDER");
  await env.db
    .prepare("UPDATE sessions SET created=unixepoch()-350 WHERE member=?")
    .bind(owner)
    .run();
  expect((await submitPlan(closing, older)).status).toBe(403);
});
test("a later month cannot strand prior previews or expose another member’s file", async () => {
  const { stage } = await prepareImport([
    { ...row(1), day: bounds(older).from },
  ]);
  await stage();
  const path = planning + "?month=" + past;
  for (const actor of [viewer, member]) {
    const { data } = await call(path, undefined, actor);
    expect(data).toMatchObject({ imports: [], importCount: 1 });
  }
  expect((await call(path, undefined, foreign)).status).toBe(404);
  await submitPlan(note, past);
  expect((await submitPlan(closing, past)).error?.code).toBe("PENDING_REVIEW");
});
test("failed snapshot and mid-write revocation roll back the period, revision and audit", async () => {
  await submitPlan(note, past);
  const revision = (await monthReport(past)).revision,
    key = uuid();
  const close = () =>
    call(planning, { ...closing, revision, month: past }, owner, key);
  for (const trigger of [
    "BEFORE INSERT ON close_snapshots BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
    "AFTER UPDATE OF revision ON workspaces BEGIN DELETE FROM sessions; END",
  ]) {
    await env.db.prepare("CREATE TRIGGER interrupt_close " + trigger).run();
    expect((await close()).status).not.toBe(200);
    await env.db.prepare("DROP TRIGGER interrupt_close").run();
    expect(await monthReport(past)).toMatchObject({ revision, closed: false });
    expect(
      await env.db
        .prepare("SELECT count(*) n FROM audit WHERE operation=?")
        .bind(key)
        .first("n"),
    ).toBe(0);
  }
  expect((await close()).status).toBe(200);
  expect((await close()).status).toBe(200);
  expect((await monthReport(past)).revision).toBe(revision + 1);
});
test("a backdated release may not consume an intervening reserved amount", async () => {
  const goal = (await submitPlan(goalInput, past)).data.id;
  const allocate = (day: number, amount: string, release = false) =>
    submitPlan(
      {
        action: "allocate",
        day: shift(bounds(past).from, day),
        goal,
        amount,
        release,
      },
      past,
    );
  expect((await allocate(1, "100")).status).toBe(200);
  expect((await allocate(4, "90", true)).status).toBe(200);
  expect((await allocate(8, "500")).status).toBe(200);
  expect((await allocate(2, "11", true)).error?.code).toBe("INSUFFICIENT_GOAL");
  expect((await allocate(2, "10", true)).status).toBe(200);
  expect((await monthReport()).goals[0]?.allocated).toBe("500");
});
test("members cannot lock a transfer they do not control and malformed balances are rejected", async () => {
  const goal = (await submitPlan(goalInput)).data.id;
  const link = await post(transfer);
  const allocation = {
    action: "allocate",
    amount: transfer.amount,
    day: today,
    goal,
    release: false,
    transfer: link,
  };
  expect((await submitPlan(allocation, currentMonth, member)).error?.code).toBe(
    "INVALID_TRANSFER",
  );
  expect((await submitPlan({ ...allocation, amount: "1" })).error?.code).toBe(
    "INVALID_TRANSFER",
  );
  expect((await submitPlan(allocation)).status).toBe(200);
  const otherGoal = (await submitPlan({ ...goalInput, name: "Travel" })).data
    .id;
  expect(
    (await submitPlan({ ...allocation, goal: otherGoal })).error?.code,
  ).toBe("INVALID_TRANSFER");
  const v = await monthReport();
  for (const observed of [
    "NaN",
    "-0",
    "0.1",
    "9223372036854775808",
    "-9223372036854775809",
  ]) {
    expect(
      (await submitPlan({ action: "reconcile", wallet: a, observed })).status,
    ).toBe(422);
  }
  expect((await monthReport()).revision).toBe(v.revision);
});

import { responseSchema } from "../packages/shared/src/agent-contract";
import { scopes, type Scope, type Queue } from "../packages/shared/src/agent";
const issueKey = async (
  permissions: readonly Scope[] = ["drafts:write"],
  key = uuid(),
) => {
  const r = await call(
    "/credentials",
    { action: "issue", name: "Synthetic", scopes: permissions, days: 7 },
    owner,
    key,
  );
  expect(r.status, r.error?.code).toBe(200);
  return r.data as { id: string; secret: string };
};
const agentCall = async (
  token: string,
  path: string,
  input?: unknown,
  key: string = uuid(),
  headers: Record<string, string> = {},
) => {
  const r = await env.mf.dispatchFetch("http://localhost/api/v1/agent" + path, {
    method: input ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
      ...(key ? { "Idempotency-Key": key } : {}),
      ...headers,
    },
    body: JSON.stringify(input),
  });
  expect(r.headers.get("cache-control")).toBe("no-store");
  const payload = (await r.json()) as {
    data: { id: string; items: { id: string }[] };
    error?: { code: string };
  };
  if (r.ok) {
    const route = (input ? "POST " : "GET ") + path.split("?")[0];
    expect(
      responseSchema(route as Parameters<typeof responseSchema>[0]).safeParse(
        payload,
      ).success,
      route,
    ).toBe(true);
  }
  return { status: r.status, ...payload };
};
const proposal = {
  kind: "expense",
  amountIdr: "150000",
  effectiveDate: today,
  walletId: a,
  categoryId: food,
  description: "Beli popok",
};
const example = [
  proposal,
  { ...proposal, amountIdr: "75000", description: "Makan siang" },
  { ...proposal, amountIdr: "350000", description: "Bayar listrik" },
];
const pending = () => read<Queue>("/reviews");
const decision = (q: Queue, action: "approve" | "reject" = "approve") => ({
  action,
  revision: q.revision,
  confirm: true,
  items: q.items.map(({ id, version }) => ({ id, version })),
});
test("agent key lifecycle enforces freshness, issuer, digest-only storage, rotation, expiry and revocation", async () => {
  const op = uuid();
  const input = {
    action: "issue",
    name: "Synthetic",
    days: 7,
    scopes: ["drafts:write"],
  };
  for (const actor of [member, viewer]) {
    expect((await call("/credentials", input, actor)).status).toBe(403);
    expect((await call("/credentials", undefined, actor)).status).toBe(403);
  }
  expect(
    (await call("/credentials", { ...input, scopes: ["admin"] })).status,
  ).toBe(422);
  const { id, secret } = await issueKey(undefined, op);
  expect(!!secret).toBe(true);
  const replay = await call("/credentials", input, owner, op);
  expect("secret" in replay.data).toBe(false);
  const saved = await env.db
    .prepare("SELECT digest FROM agent_keys WHERE id=?")
    .bind(id)
    .first<string>("digest");
  expect(saved === hash(secret.split(".")[1]!)).toBe(true);
  expect(JSON.stringify(await read("/credentials")).includes(saved!)).toBe(
    false,
  );
  expect(
    JSON.stringify(await env.db.prepare("SELECT * FROM audit").all()).includes(
      secret.split(".")[1]!,
    ),
  ).toBe(false);
  const rotate = {
    action: "rotate",
    id,
    generation: 1,
    days: 7,
    confirm: true,
  };
  const refreshed = await call("/credentials", rotate);
  expect(refreshed.status).toBe(200);
  const replacement = (refreshed.data as { id: string; secret: string }).secret;
  expect((await agentCall(secret, "/drafts", proposal)).status).toBe(401);
  expect((await agentCall(replacement, "/drafts", proposal)).status).toBe(201);
  expect((await call("/credentials", rotate)).status).toBe(412);
  expect(
    (
      await call("/credentials", {
        action: "revoke",
        generation: 2,
        id,
        confirm: true,
      })
    ).status,
  ).toBe(200);
  expect((await agentCall(replacement, "/drafts", proposal)).status).toBe(401);
  expect((await call("/reviews", decision(await pending()))).error?.code).toBe(
    "INACTIVE_AGENT",
  );
  expect(
    (await call("/reviews", decision(await pending(), "reject"))).status,
  ).toBe(200);
  const expired = await issueKey();
  await env.db
    .prepare(
      "UPDATE agent_keys SET created=unixepoch()-2,expires=unixepoch()-1 WHERE id=?",
    )
    .bind(expired.id)
    .run();
  expect((await agentCall(expired.secret, "/drafts", proposal)).status).toBe(
    401,
  );
  await env.db.prepare("UPDATE sessions SET created=unixepoch()-301").run();
  expect((await call("/credentials", input)).status).toBe(403);
  expect(await balances()).toEqual(["1000000", "200000"]);
});
test("agent permissions are independent, cannot enter human routes, change status or cross workspaces", async () => {
  const { secret } = await issueKey();
  for (const route of [
    "/wallets",
    "/categories",
    "/summary",
    "/spending/categories",
    "/drafts",
    "/transactions",
    "/budgets/status",
    "/reviews/monthly",
  ])
    expect((await agentCall(secret, route)).status).toBe(403);
  const reader = await issueKey(["drafts:read"]);
  expect((await agentCall(reader.secret, "/drafts", proposal)).status).toBe(
    403,
  );
  expect((await agentCall(tokens[owner]!, "/drafts", proposal)).status).toBe(
    401,
  );
  expect(
    (await agentCall(secret, "/drafts", proposal, uuid(), { Origin: origin }))
      .status,
  ).toBe(403);
  expect((await agentCall(secret, "/drafts", proposal, "")).status).toBe(422);
  for (const path of [
    "/reviews",
    "/transactions",
    "/planning",
    "/credentials",
  ]) {
    const res = await env.mf.dispatchFetch(
      "http://localhost/api/v1/workspaces/" + w + path,
      {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + secret,
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );
    expect(res.status).toBe(401);
  }
  for (const bad of [
    { status: "posted" },
    { confirmDuplicate: true },
    { workspace: other },
    { categoryId: outside },
    { walletId: outside },
    { amountIdr: "1.01" },
    { amountIdr: 1 },
    { amountIdr: "0" },
    { effectiveDate: shift(today, 1) },
  ]) {
    expect(
      (await agentCall(secret, "/drafts", { ...proposal, ...bad })).status,
    ).toBe(422);
  }
  expect(
    (
      await agentCall(secret, "/drafts/batch", {
        items: [proposal, { ...proposal, categoryId: salary }],
      })
    ).status,
  ).toBe(422);
  expect(
    (
      await agentCall(secret, "/drafts/batch", {
        items: Array(11).fill(proposal),
      })
    ).status,
  ).toBe(422);
  expect((await pending()).items).toHaveLength(0);
  expect(await balances()).toEqual(["1000000", "200000"]);
});
test("three agent proposals are invisible to balances until explicit review, concurrent replay posts once", async () => {
  const { secret } = await issueKey(scopes);
  const op = uuid(),
    send = () => agentCall(secret, "/drafts/batch", { items: example }, op);
  const [x, y] = await Promise.all([send(), send()]);
  expect(x.status, x.error?.code).toBe(201);
  expect(y.data).toEqual(x.data);
  expect((await agentCall(secret, "/drafts", proposal, op)).error?.code).toBe(
    "KEY_REUSED",
  );
  expect((await agentCall(secret, "/drafts")).data.items).toHaveLength(3);
  const second = await issueKey(["drafts:read"]);
  expect((await agentCall(second.secret, "/drafts")).data.items).toHaveLength(
    0,
  );
  expect(
    (await agentCall(second.secret, "/drafts?before=" + x.data.items[0]!.id))
      .status,
  ).toBe(404);
  const q = await pending();
  expect(q.items).toHaveLength(3);
  expect((await monthReport()).pending).toBe(3);
  expect((await dashboard()).summary.expenses).toBe("0");
  const input = decision(q);
  expect((await call("/reviews", input, viewer)).status).toBe(403);
  expect((await call("/reviews", input, foreign)).status).toBe(404);
  expect((await call("/reviews", { ...input, confirm: false })).status).toBe(
    422,
  );
  expect(await balances()).toEqual(["1000000", "200000"]);
  const key = uuid(),
    approve = () => call("/reviews", input, member, key);
  const results = await Promise.all([approve(), approve()]);
  expect(results.map((v) => v.status)).toEqual([200, 200]);
  expect((await call("/reviews", input)).status).toBe(412);
  expect(await balances()).toEqual(["425000", "200000"]);
  expect((await dashboard()).summary.expenses).toBe("575000");
  expect((await pending()).items).toHaveLength(0);
  expect(
    await env.db
      .prepare(
        "SELECT count(*) n FROM transactions WHERE source='agent' AND creator=?",
      )
      .bind(member)
      .first("n"),
  ).toBe(3);
  expect(
    await env.db
      .prepare("SELECT count(*) n FROM audit WHERE action='review-approve'")
      .first("n"),
  ).toBe(1);
});
test("pending drafts block close, rejection leaves balances unchanged, and closed periods reject agent writes", async () => {
  const { secret } = await issueKey();
  const input = { ...proposal, effectiveDate: bounds(past).from };
  await submitPlan(note, past);
  expect((await agentCall(secret, "/drafts", input)).status).toBe(201);
  expect((await submitPlan(closing, past)).error?.code).toBe("PENDING_REVIEW");
  expect(
    (await call("/reviews", decision(await pending(), "reject"), member))
      .status,
  ).toBe(200);
  expect((await submitPlan(closing, past)).status).toBe(200);
  expect((await agentCall(secret, "/drafts", input)).error?.code).toBe(
    "PERIOD_CLOSED",
  );
  expect(await balances()).toEqual(["1000000", "200000"]);
});
test("approval checks duplicates, stale edits and aggregate overdraft, rolls back a failed second entry", async () => {
  const { secret } = await issueKey();
  const large = { ...proposal, amountIdr: "600000" };
  await agentCall(secret, "/drafts/batch", { items: [large, large] });
  const q = await pending(),
    draft = q.items[0]!;
  expect(draft.warnings).toContain("POSSIBLE_DUPLICATE");
  expect((await call("/reviews", decision(q))).error?.code).toBe(
    "POSSIBLE_DUPLICATE",
  );
  expect(
    (
      await call("/reviews", {
        ...decision(q),
        duplicates: q.items.map((i) => i.id),
      })
    ).error?.code,
  ).toBe("OVERDRAFT");
  const edit = {
    action: "edit",
    id: draft.id,
    revision: q.revision,
    version: draft.version,
    input: proposal,
  };
  expect((await call("/reviews", edit, member)).status).toBe(200);
  expect((await call("/reviews", decision(q))).status).toBe(412);
  const updated = await pending();
  expect(updated.items.every((v) => !v.warnings.length)).toBe(true);
  const op = uuid(),
    approve = () => call("/reviews", decision(updated), owner, op);
  await env.db
    .prepare(
      "CREATE TRIGGER stop_post BEFORE INSERT ON transactions WHEN NEW.source='agent' AND EXISTS(SELECT 1 FROM transactions WHERE source='agent') BEGIN SELECT RAISE(ABORT,'fixture'); END",
    )
    .run();
  expect((await approve()).status).toBe(503);
  expect(await balances()).toEqual(["1000000", "200000"]);
  expect(await pending()).toEqual(updated);
  await env.db.prepare("DROP TRIGGER stop_post").run();
  expect((await approve()).status).toBe(200);
  expect(await balances()).toEqual(["250000", "200000"]);
});
test("scoped agent reports use posted data only, redact private fields and include transfer fee once", async () => {
  const { secret } = await issueKey(scopes);
  const input = {
    kind: "transfer",
    amountIdr: "300000",
    feeIdr: "2500",
    walletId: a,
    destinationId: b,
    description: "Move",
    effectiveDate: today,
  };
  expect((await agentCall(secret, "/drafts", input)).status).toBe(201);
  await submitPlan(note);
  await submitPlan(budget);
  const dates = "?from=" + today + "&to=" + today;
  expect((await agentCall(secret, "/summary" + dates)).data).toMatchObject({
    expenses: "0",
  });
  expect(
    (
      await call("/reviews", {
        ...decision(await pending()),
        notes: "Private test",
      })
    ).status,
  ).toBe(200);
  expect(await balances()).toEqual(["697500", "500000"]);
  expect((await agentCall(secret, "/wallets")).data).toHaveLength(2);
  expect((await agentCall(secret, "/categories")).data).toHaveLength(3);
  const page = await agentCall(secret, "/transactions" + dates);
  expect(page.data.items).toHaveLength(2);
  expect(JSON.stringify(page.data)).not.toContain("Private test");
  expect((await agentCall(secret, "/summary" + dates)).data).toMatchObject({
    expenses: "2500",
    flow: "-2500",
    savingsBps: null,
  });
  expect(
    (await agentCall(secret, "/spending/categories" + dates)).data,
  ).toEqual([{ categoryId: "", amountIdr: "2500" }]);
  expect(
    (await agentCall(secret, "/budgets/status?month=" + currentMonth)).data,
  ).toMatchObject({ limit: "200000", used: "2500", usageBps: "125" });
  const review = await agentCall(
    secret,
    "/reviews/monthly?month=" + currentMonth,
  );
  expect(review.data).toMatchObject({
    closed: false,
    current: { expenses: "2500" },
  });
  expect(JSON.stringify(review.data)).not.toContain(note.message);
  expect(
    (await agentCall(secret, "/summary" + dates + "&workspace=" + other))
      .status,
  ).toBe(422);
});
test("agent write rate is bounded before a replay or new submission", async () => {
  const { secret } = await issueKey();
  const key = uuid();
  // Seed both adjacent fixed windows so the test remains valid at a minute boundary.
  const bucket = Math.floor(Date.now() / 60000);
  for (const n of [bucket, bucket + 1])
    await env.db
      .prepare("INSERT INTO limits VALUES(?,14,unixepoch()+120)")
      .bind(hash("agent-write:" + secret.split(".")[0]!.slice(4) + ":" + n))
      .run();
  expect((await agentCall(secret, "/drafts", proposal, key)).status).toBe(201);
  expect((await agentCall(secret, "/drafts", proposal)).status).toBe(429);
  expect((await pending()).items).toHaveLength(1);
});
test("agent submission and human approval recheck authority at commit and preserve retry keys on rollback", async () => {
  const { secret } = await issueKey();
  const key = uuid();
  await env.db
    .prepare(
      "CREATE TRIGGER revoke_key AFTER UPDATE OF revision ON workspaces BEGIN UPDATE agent_keys SET revoked=unixepoch(); END",
    )
    .run();
  expect((await agentCall(secret, "/drafts", proposal, key)).status).toBe(412);
  await env.db.prepare("DROP TRIGGER revoke_key").run();
  expect((await pending()).items).toHaveLength(0);
  expect(
    await env.db.prepare("SELECT count(*) n FROM agent_requests").first("n"),
  ).toBe(0);
  expect((await agentCall(secret, "/drafts", proposal, key)).status).toBe(201);
  const q = await pending(),
    op = uuid();
  await env.db
    .prepare(
      "CREATE TRIGGER revoke_user AFTER UPDATE OF revision ON workspaces BEGIN UPDATE members SET disabled=1 WHERE role='member'; END",
    )
    .run();
  expect((await call("/reviews", decision(q), member, op)).status).toBe(412);
  await env.db.prepare("DROP TRIGGER revoke_user").run();
  expect(await pending()).toEqual(q);
  expect(await balances()).toEqual(["1000000", "200000"]);
  expect((await call("/reviews", decision(q), member, op)).status).toBe(200);
  expect(await balances()).toEqual(["850000", "200000"]);
});
test("competing approval and rejection have one winner and cannot change a terminal decision", async () => {
  const { secret } = await issueKey();
  await agentCall(secret, "/drafts/batch", { items: example });
  const q = await pending();
  const [approve, reject] = await Promise.all([
    call("/reviews", decision(q)),
    call("/reviews", decision(q, "reject"), member),
  ]);
  expect([approve.status, reject.status].sort()).toEqual([200, 412]);
  const expected = approve.status === 200 ? "425000" : "1000000";
  expect(await balances()).toEqual([expected, "200000"]);
  expect((await pending()).items).toHaveLength(0);
  expect(
    (
      await call("/reviews", {
        ...decision(q),
        revision: (await pending()).revision,
      })
    ).status,
  ).toBe(412);
  expect(await balances()).toEqual([expected, "200000"]);
});
test("agent queue and approval bounds, independent read scope, full batch ledger and fee consistency", async () => {
  const { secret } = await issueKey(["drafts:write", "drafts:read"]);
  const ten = Array.from({ length: 10 }, (_, i) => ({
    kind: "transfer",
    amountIdr: String(100 + i),
    feeIdr: "1",
    description: "Fixture",
    walletId: a,
    destinationId: b,
    effectiveDate: today,
  }));
  for (let i = 0; i < 10; i++)
    expect(
      (await agentCall(secret, "/drafts/batch", { items: ten })).status,
    ).toBe(201);
  expect((await agentCall(secret, "/drafts", proposal)).error?.code).toBe(
    "QUEUE_FULL",
  );
  const q = await pending();
  expect(q.items).toHaveLength(100);
  expect((await agentCall(secret, "/drafts")).data.items).toHaveLength(25);
  expect(
    (await agentCall(secret, "/transactions?from=" + today + "&to=" + today))
      .status,
  ).toBe(403);
  expect((await call("/reviews", decision(q))).status).toBe(422);
  const chosen = { ...q, items: q.items.slice(0, 10) };
  const input = decision(chosen);
  expect((await call("/reviews", input)).error?.code).toBe(
    "POSSIBLE_DUPLICATE",
  );
  expect(
    (
      await call("/reviews", {
        ...input,
        duplicates: chosen.items.map((r) => r.id),
      })
    ).status,
  ).toBe(200);
  const total = chosen.items.reduce(
    (s, v) => s + BigInt(v.input.amountIdr),
    0n,
  );
  expect(await balances()).toEqual([
    String(1000000n - total - 10n),
    String(200000n + total),
  ]);
  expect((await dashboard()).summary.expenses).toBe("10");
  expect((await pending()).items).toHaveLength(90);
}, 15000);
