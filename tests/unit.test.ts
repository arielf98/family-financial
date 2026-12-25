import { test, expect } from "vitest";
import {
  money,
  name,
  invite,
  category,
  jakartaDate,
  total,
  type Wallet,
} from "../packages/shared/src";
test.each(["-1", "0.1", "01", "1e3", "Rp1", "1000000000000", "", 0])(
  "reject noncanonical money %s",
  (v) => expect(money.safeParse(v).success).toBe(false),
);
test("integer sums remain exact, exclude hidden and archived balances", () => {
  const wallet: Wallet = {
    id: crypto.randomUUID(),
    name: "A",
    kind: "cash",
    opening: "999999999999",
    balance: "999999999999",
    opened: "2026-01-01",
    archived: 0,
    version: 1,
    owner: crypto.randomUUID(),
    color: "emerald",
    icon: "bank",
    included: true,
  };
  expect(
    total([
      wallet,
      wallet,
      { ...wallet, included: false },
      { ...wallet, archived: 1 },
    ]),
  ).toBe(1999999999998n);
});
test("Jakarta year boundary", () => {
  expect(jakartaDate(new Date("2026-12-31T16:59:59Z"))).toBe("2026-12-31");
  expect(jakartaDate(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
});
test("normalize names, reject unknown fields and privileged invitations", () => {
  expect(name.parse("  Ａ   B ")).toBe("A B");
  expect(name.safeParse("<b>").success).toBe(false);
  expect(invite.safeParse({ name: "Test", role: "owner" }).success).toBe(false);
  expect(
    category.safeParse({
      name: "Test",
      kind: "expense",
      icon: "cart",
      color: "rose",
      parent: null,
      workspace: "bad",
    }).success,
  ).toBe(false);
});

import { summary, posting, prior, range } from "../packages/shared/src";
test("exact net cash and integer percentage half ties", () => {
  expect(summary("0", "-450")).toEqual({
    expenses: "-450",
    income: "0",
    flow: "450",
    savingsBps: null,
  });
  expect(summary("20000", "19999").savingsBps).toBe("1");
  expect(summary("20000", "20001").savingsBps).toBe("-1");
  expect(summary("9007199254740993", "9007199254740992").flow).toBe("1");
});
test("calendar periods handle leap days and shorter months", () => {
  expect(prior("2024-03-01", "2024-03-31")).toEqual({
    from: "2024-02-01",
    to: "2024-02-29",
  });
  expect(prior("2026-01-01", "2026-01-05")).toEqual({
    from: "2025-12-01",
    to: "2025-12-05",
  });
  expect(
    range.safeParse({ from: "2026-02-29", to: "2026-03-01" }).success,
  ).toBe(false);
  expect(
    range.safeParse({ from: "2024-01-01", to: "2025-01-01" }).success,
  ).toBe(false);
});
test("postings require correct references and reject unsafe monetary input", () => {
  const tx = {
    kind: "transfer",
    wallet: crypto.randomUUID(),
    destination: crypto.randomUUID(),
    amount: "1",
    day: "2026-01-01",
  };
  expect(posting.safeParse(tx).success).toBe(true);
  for (const extra of [
    { amount: "0" },
    { amount: "1.5" },
    { amount: 12 },
    { destination: tx.wallet },
    { fee: "-1" },
    { category: tx.wallet },
    { status: "posted" },
    { source: "agent" },
    { kind: "income" },
  ])
    expect(posting.safeParse({ ...tx, ...extra }).success).toBe(false);
});

import {
  readCsv,
  normalize,
  parseAmount,
  validateDraft,
  safeCsv,
  guess,
  validMap,
} from "../apps/web/src/imports/csv";
test("CSV locale grouping and integer-only decimals", () => {
  expect(parseAmount("Rp 1.234.567,00", "id")).toBe(1234567n);
  expect(parseAmount("-3,502.00", "en")).toBe(-3502n);
  for (const input of [
    "1,234",
    "1.25",
    "1,9",
    "1e5",
    "9.99.999",
    "+ 4",
    "USD 2",
    "1000000000000",
  ])
    expect(parseAmount(input, "id")).toBeNull();
});
test("CSV signed and split columns, date conventions, repair and exclusion", () => {
  const category = {
    id: crypto.randomUUID(),
    name: "Makanan",
    kind: "expense",
    archived: 0,
  } as import("../packages/shared/src").Category;
  const grid = readCsv(
    '\uFEFFDate;Amount;Category;Description\r\n29/02/2024;-1.500;Makanan;"A;B"',
    "",
  );
  const m = guess(grid.head);
  m.format = "dmy";
  const d = normalize(grid.data[0]!, m, 1, [category]);
  expect(validateDraft(d)).toMatchObject({
    amount: "1500",
    day: "2024-02-29",
    description: "A;B",
    kind: "expense",
  });
  expect(normalize(grid.data[0]!, { ...m, invert: true }, 1, []).kind).toBe(
    "income",
  );
  const split = guess(["date", "credit", "debit"]);
  expect(normalize(["2024-01-01", "100", ""], split, 1, []).kind).toBe(
    "income",
  );
  expect(
    normalize(["2024-01-01", "", "100"], { ...split, invert: true }, 1, [])
      .kind,
  ).toBe("income");
  expect(normalize(["2024-01-01", "100", "10"], split, 1, []).amount).toBe("");
  expect(normalize(["2024-02-30", "1", ""], split, 1, []).day).toBe("");
  expect(validMap({ ...m, date: m.amount }, 4)).toBe(false);
});
test("malformed, excessive and non-text inputs fail and spreadsheet cells remain data", () => {
  for (const input of [
    'a,b\n"broken,2',
    "a,b\n3",
    "a,b\n1,\0",
    "a,b\n" + "1,2\n".repeat(301),
  ])
    expect(() => readCsv(input, ",")).toThrow();
  const cells = [
    "=1+1",
    "  +a",
    "-1",
    "@a",
    "\r\nx",
    "\tq",
    "−6",
    "Ａ",
    'a,"b',
  ];
  const escaped = safeCsv([cells.map((_, i) => String(i)), cells]);
  expect(readCsv(escaped, ",").data[0]).toEqual(
    cells.map((c, i) => (i < 7 ? "'" + c : c)),
  );
});

import { growthBps } from "../packages/shared/src";
test("signed growth uses integer basis points only with positive comparison bases", () => {
  expect(growthBps("3", "2")).toBe("5000");
  expect(growthBps("19999", "20000")).toBe("-1");
  expect(growthBps("10", "0")).toBeNull();
  expect(growthBps("10", "-500")).toBeNull();
});
test("currency columns cannot silently mix currencies", () => {
  expect(() =>
    readCsv("Date,Amount,Currency\n2026-01-01,100,USD", ","),
  ).toThrow("CURRENCY");
  expect(
    readCsv("Date,Amount,Currency\n2026-01-01,100,IDR", ",").data,
  ).toHaveLength(1);
});

import {
  bounds,
  envelopes,
  status,
  usage,
} from "../packages/shared/src/planning";
test("budget thresholds use exact numbers before rounding", () => {
  expect(status("7999999", "10000000")).toBe("normal");
  expect(status("80", "100")).toBe("near");
  expect(status("9999999", "10000000")).toBe("near");
  expect(status("100", "100")).toBe("reached");
  expect(status("10000001", "10000000")).toBe("over");
  expect(status("300", "0")).toBe("none");
  expect(usage("1", null)).toBeNull();
  expect(usage("-5", "20")).toBe("-2500");
  expect(bounds("2024-02")).toEqual({
    from: "2024-02-01",
    to: "2024-02-29",
    previous: "2024-01",
  });
});
test("nested allocations reserve part of the parent and never count twice", () => {
  const cats = [
    { category: "a", parent: null, archived: 0 },
    { category: "b", parent: "a", archived: 0 },
    { category: "c", parent: "a", archived: 0 },
  ];
  const items = [
    { category: "a", amount: "100" },
    { category: "b", amount: "60" },
    { category: "c", amount: "30" },
  ];
  expect(envelopes(items, cats)).toBe("100");
  expect(envelopes(items.slice(1), cats)).toBe("90");
  expect(
    envelopes([{ category: "a", amount: "0" }, ...items.slice(1)], cats),
  ).toBe("90");
  expect(envelopes([...items, items[1]!], cats)).toBeNull();
  expect(
    envelopes([...items.slice(0, 2), { category: "c", amount: "41" }], cats),
  ).toBeNull();
});

import { openApi } from "../packages/shared/src/agent-contract";
import { permissions } from "../packages/shared/src/agent";
test("the OpenAPI document matches every scoped route and includes no posting operation", async () => {
  const contract = openApi();
  expect(Object.values(contract.paths).flatMap(Object.keys)).toHaveLength(
    Object.keys(permissions).length,
  );
  expect(
    Object.entries(contract.paths)
      .filter(([, v]) => v.post)
      .map(([path]) => path),
  ).toEqual(["/drafts", "/drafts/batch"]);
  await expect(JSON.stringify(contract, null, 2) + "\n").toMatchFileSnapshot(
    "../docs/openapi.json",
  );
});
