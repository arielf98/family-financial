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

import {summary,posting,prior,range} from '../packages/shared/src'
test('exact net cash and integer percentage half ties',()=>{
 expect(summary('0','-450')).toEqual({expenses:'-450',income:'0',flow:'450',savingsBps:null})
 expect(summary('20000','19999').savingsBps).toBe('1')
 expect(summary('20000','20001').savingsBps).toBe('-1')
 expect(summary('9007199254740993','9007199254740992').flow).toBe('1')
})
test('calendar periods handle leap days and shorter months',()=>{
 expect(prior('2024-03-01','2024-03-31')).toEqual({from:'2024-02-01',to:'2024-02-29'})
 expect(prior('2026-01-01','2026-01-05')).toEqual({from:'2025-12-01',to:'2025-12-05'})
 expect(range.safeParse({from:'2026-02-29',to:'2026-03-01'}).success).toBe(false)
 expect(range.safeParse({from:'2024-01-01',to:'2025-01-01'}).success).toBe(false)
})
test('postings require correct references and reject unsafe monetary input',()=>{
 const tx={kind:'transfer',wallet:crypto.randomUUID(),destination:crypto.randomUUID(),amount:'1',day:'2026-01-01'}
 expect(posting.safeParse(tx).success).toBe(true)
 for(const extra of [{amount:'0'},{amount:'1.5'},{amount:12},{destination:tx.wallet},{fee:'-1'},{category:tx.wallet},{status:'posted'},{source:'agent'},{kind:'income'}])expect(posting.safeParse({...tx,...extra}).success).toBe(false)
})
