import { z } from "zod";
import {
  id,
  money,
  name,
  civil,
  monthStart,
  shift,
  type Summary,
} from "./index";

export const month = z
  .string()
  .regex(/^(19\d\d|[2-9]\d{3})-(0[1-9]|1[0-2])$/)
  .refine((m) => m < "9999-12");
export function bounds(m: string) {
  const from = m + "-01";
  return {
    from,
    to: shift(monthStart(from, 1), -1),
    previous: monthStart(from, -1).slice(0, 7),
  };
}
const positive = money.refine((v) => v !== "0");
const base = { month, revision: z.int().nonnegative() };
const message = z.string().trim().min(1).max(500);
const limit = z.strictObject({ category: id, amount: money });
const signed = z
  .string()
  .regex(/^(?:0|-?[1-9]\d{0,18})$/, { abort: true })
  .refine(
    (s) =>
      BigInt(s) >= -9223372036854775808n && BigInt(s) <= 9223372036854775807n,
  );
export const planCommand = z.discriminatedUnion("action", [
  z.strictObject({
    ...base,
    action: z.literal("budget"),
    overall: money.nullable(),
    items: z.array(limit).max(300),
  }),
  z.strictObject({
    ...base,
    action: z.literal("copy"),
    confirm: z.literal(true),
  }),
  z.strictObject({
    ...base,
    action: z.literal("goal"),
    name,
    description: z.string().trim().max(240),
    target: positive,
    due: civil,
    monthly: money,
    wallet: id.nullable(),
  }),
  z.strictObject({
    ...base,
    action: z.literal("pause"),
    goal: id,
    paused: z.boolean(),
  }),
  z.strictObject({
    ...base,
    action: z.literal("allocate"),
    goal: id,
    day: civil,
    amount: positive,
    release: z.boolean(),
    transfer: id.nullable().default(null),
    note: z.string().trim().max(160).default(""),
  }),
  z.strictObject({ ...base, action: z.literal("note"), message }),
  z.strictObject({
    ...base,
    action: z.literal("reconcile"),
    wallet: id,
    observed: signed,
  }),
  z.strictObject({
    ...base,
    action: z.literal("close"),
    confirm: z.literal(true),
    transactions: z.literal(true),
    flow: z.literal(true),
    budgets: z.literal(true),
    savings: z.literal(true),
    notes: z.literal(true),
  }),
  z.strictObject({
    ...base,
    action: z.literal("reopen"),
    confirm: z.literal(true),
    reason: message,
  }),
  z.strictObject({
    ...base,
    action: z.literal("discard"),
    batch: id,
    confirm: z.literal(true),
  }),
]);
export type Command = z.output<typeof planCommand>;
export type Envelope = z.output<typeof limit>;
export type BudgetGroup = {
  category: string;
  parent: string | null;
  name: string;
  label: string | null;
  used: string;
  amount: string | null;
  archived: number;
};
export type Goal = {
  id: string;
  name: string;
  description: string;
  wallet: string | null;
  walletName: string | null;
  target: string;
  monthly: string;
  start: string;
  due: string;
  allocated: string;
  period: string;
  paused: number;
};
export type GoalEntry = {
  id: string;
  day: string;
  delta: string;
  actor: string;
  note: string;
  transfer: string | null;
};
export type Observation = {
  id: string;
  name: string;
  balance: string;
  expected: string | null;
  observed: string | null;
  actor: string | null;
  created: number | null;
};
export type Monthly = {
  month: string;
  revision: number;
  closed: boolean;
  lockedBy: string | null;
  closedAt: number | null;
  closedBy: string | null;
  version: number | null;
  current: Summary;
  previous: Summary;
  overall: string | null;
  hasBudget: boolean;
  allocated: string;
  groups: BudgetGroup[];
  goals: Goal[];
  wallets: Observation[];
  classes: { key: string; amount: string }[];
  fees: string;
  notes: { actor: string; name: string; created: number; message: string }[];
  pending: number;
  importCount: number;
  imports: { id: string; filename: string; actor: string }[];
  earlier: string | null;
};
export function status(used: string, cap: string | null) {
  if (!cap || BigInt(cap) === 0n) return "none";
  const a = BigInt(used),
    b = BigInt(cap);
  return a > b
    ? "over"
    : a === b
      ? "reached"
      : a * 5n >= b * 4n
        ? "near"
        : "normal";
}
export function usage(used: string, cap: string | null) {
  if (!cap || BigInt(cap) === 0n) return null;
  const n = BigInt(used),
    d = BigInt(cap);
  return String(
    (((n < 0n ? -n : n) * 10000n + d / 2n) / d) * (n < 0n ? -1n : 1n),
  );
}
export function envelopes(
  items: Envelope[],
  categories: Pick<BudgetGroup, "category" | "parent" | "archived">[],
) {
  const byID = new Map(categories.map((c) => [c.category, c]));
  const caps = new Map(items.map((v) => [v.category, BigInt(v.amount)]));
  if (caps.size !== items.length) return null;
  const children = new Map<string, bigint>();
  let total = 0n;
  for (const { category } of items) {
    const c = byID.get(category);
    if (!c || c.archived) return null;
    const cap = caps.get(category)!;
    if (c.parent && caps.get(c.parent)) {
      const reserved = (children.get(c.parent) ?? 0n) + cap;
      if (reserved > caps.get(c.parent)!) return null;
      children.set(c.parent, reserved);
    } else total += cap;
  }
  return String(total);
}
export function reconciled(row: Observation) {
  return row.observed === row.balance && row.expected === row.balance;
}
