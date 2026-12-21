import { z } from "zod";
export const name = z
  .string()
  .trim()
  .normalize("NFKC")
  .min(1)
  .max(48)
  .regex(/^[\p{L}\p{M}\p{N} &.'()/-]+$/u)
  .transform((s) => s.replace(/ +/g, " ").trim())
  .pipe(z.string().min(1));
export const money = z.string().regex(/^(0|[1-9][0-9]{0,11})$/);
export const id = z.uuid();
export const version = z.int().positive();
export const invite = z.strictObject({
  name,
  role: z.enum(["member", "viewer"]),
});
export const icons = [
  "wallet",
  "bank",
  "cash",
  "cart",
  "home",
  "heart",
  "car",
  "gift",
] as const;
export const colors = ["emerald", "blue", "rose", "amber", "violet"] as const;
const appearance = { name, icon: z.enum(icons), color: z.enum(colors) };
export const walletKinds = [
  "bank",
  "cash",
  "ewallet",
  "savings",
  "investment",
] as const;
export const walletEdit = z.strictObject({
  ...appearance,
  kind: z.enum(walletKinds),
  owner: id,
  included: z.boolean(),
});
export const walletCreate = walletEdit.extend({ opening: money });
export const category = z.strictObject({
  ...appearance,
  kind: z.enum(["expense", "income"]),
  parent: id.nullable(),
});
export const archive = z.strictObject({ version });
export const merge = archive.extend({
  target: id,
  targetVersion: version,
  confirm: z.literal(true),
});
export type Role = "owner" | "member" | "viewer";
export type Member = { id: string; name: string; role: Role };
export type Session = Member & {
  workspace: string;
  family: string;
  expires: number;
  created: number;
};
type Base = { id: string; version: number; archived: number };
export type Wallet = Base & z.infer<typeof walletCreate> & { opened: string };
export type Category = Base &
  z.infer<typeof category> & { label: string | null; merged: string | null };
export type Family = {
  members: Member[];
  wallets: Wallet[];
  categories: Category[];
};
export function total(wallets: Wallet[]) {
  return wallets.reduce(
    (sum, w) => (w.included && !w.archived ? sum + BigInt(w.opening) : sum),
    0n,
  );
}
export function jakartaDate(now: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    dateStyle: "short",
  }).format(now);
}
