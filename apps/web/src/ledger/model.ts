import {
  jakartaDate,
  monthStart,
  shift,
  type Family,
  type Transaction,
  type Session,
  type Filters,
} from "@msf/shared";
import type { Translate } from "../ui";
import { label, errorText } from "../Editor";

export type Context = {
  t: Translate;
  family: Family;
  session: Session;
  base: string;
  masked: boolean;
  money: (n: bigint) => string;
};
export type Entry =
  | { mode: "new" }
  | {
      mode: "duplicate" | "edit" | "refund" | "void" | "view";
      row: Transaction;
    };
export type Open = (entry: Entry) => void;
export const kinds = [
  "expense",
  "income",
  "transfer",
  "refund",
  "fee",
  "opening",
] as const;
export const kindName = (kind: Transaction["kind"], t: Translate) =>
  t(
    {
      expense: "Pengeluaran",
      income: "Pemasukan",
      transfer: "Transfer",
      refund: "Pengembalian dana",
      fee: "Biaya transfer",
      opening: "Saldo awal",
    }[kind],
    {
      expense: "Expense",
      income: "Income",
      transfer: "Transfer",
      refund: "Refund",
      fee: "Transfer fee",
      opening: "Opening balance",
    }[kind],
  );
export function amount(row: Transaction, ctx: Context) {
  const sign =
    row.kind === "transfer" || row.kind === "opening"
      ? ""
      : row.kind === "income" || row.kind === "refund"
        ? "+"
        : "−";
  return ctx.masked ? "••••••" : sign + ctx.money(BigInt(row.amount));
}
export function names(ctx: Context) {
  const { family, t } = ctx;
  const people = new Map(family.members.map((m) => [m.id, m.name]));
  const wallets = new Map(family.wallets.map((w) => [w.id, w.name]));
  const categories = new Map(family.categories.map((c) => [c.id, label(c, t)]));
  return {
    person: (id: string) => people.get(id) ?? t("Nonaktif", "Inactive"),
    wallet: (id: string) => wallets.get(id) ?? "—",
    category: (id: string | null) =>
      id ? (categories.get(id) ?? "—") : kindName("fee", t),
    route: (row: Transaction) =>
      (wallets.get(row.wallet) ?? "—") +
      (row.destination ? " → " + wallets.get(row.destination) : ""),
    title: (row: Transaction) =>
      row.description ||
      row.merchant ||
      (row.category ? categories.get(row.category) : null) ||
      kindName(row.kind, t),
  };
}
export function period(preset: string): Filters {
  const today = jakartaDate(new Date()),
    first = monthStart(today);
  if (preset === "last")
    return { from: monthStart(today, -1), to: shift(first, -1) };
  if (preset === "year")
    return { from: today.slice(0, 4) + "-01-01", to: today };
  return {
    from: monthStart(
      today,
      preset === "three" ? -2 : preset === "six" ? -5 : 0,
    ),
    to: today,
  };
}
export function issue(e: unknown, t: Translate) {
  const descriptions: Record<string, [string, string]> = {
    OVERDRAFT: [
      "Saldo akan negatif. Periksa transaksi, tambahkan catatan dan konfirmasi.",
      "Balance would be negative. Add a note and confirm.",
    ],
    POSSIBLE_DUPLICATE: [
      "Ada transaksi serupa. Konfirmasi jika ini transaksi baru.",
      "A similar transaction exists. Confirm a separate entry.",
    ],
    INVALID_REFUND: [
      "Periksa tanggal dan transaksi asal.",
      "Check the original expense and the refund date.",
    ],
    REFUND_LIMIT: [
      "Jumlah melebihi sisa yang bisa dikembalikan.",
      "Amount exceeds the remaining refundable expense.",
    ],
    GOAL_LINK: [
      "Transfer sudah terhubung ke target tabungan.",
      "This transfer is linked to a savings goal.",
    ],
    HAS_REFUND: [
      "Batalkan pengembalian dana terkait lebih dahulu.",
      "Void linked refunds first.",
    ],
    INVALID_WALLET: ["Pilih dompet aktif.", "Choose an active wallet."],
    INVALID_CATEGORY: [
      "Pilih kategori aktif yang sesuai.",
      "Choose a matching active category.",
    ],
    PERIOD_CLOSED: [
      "Perubahan akan memengaruhi periode tertutup.",
      "This would change a closed period.",
    ],
    FUTURE_DATE: [
      "Tanggal tidak boleh di masa depan.",
      "Future dates are not allowed.",
    ],
    RETRY_WRITE: [
      "Data lain baru disimpan. Coba lagi.",
      "Another change was saved. Retry.",
    ],
    KEY_REUSED: [
      "Permintaan sebelumnya sudah tercatat. Muat ulang untuk memeriksa.",
      "Earlier request already saved. Reload to check.",
    ],
  };
  const copy = e instanceof Error ? descriptions[e.message] : undefined;
  return copy ? t(...copy) : errorText(e, t);
}
