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
