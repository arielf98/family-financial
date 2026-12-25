import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  type Dashboard,
  type Filters,
  type Transaction,
  range,
} from "@msf/shared";
import {
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  ChevronRight,
} from "lucide-react";
import { request } from "../api";
import { Button } from "../ui";
import {
  period,
  issue,
  amount,
  names,
  kindName,
  type Context,
  type Open,
} from "./model";

const DashboardCharts = lazy(() => import("../planning/Dashboard"));
export function RecordButton({
  ctx,
  open,
  row,
}: {
  ctx: Context;
  open: Open;
  row: Transaction;
}) {
  const n = names(ctx),
    positive = ["income", "opening", "refund"].includes(row.kind);
  const Icon =
    row.kind === "transfer"
      ? ArrowLeftRight
      : positive
        ? ArrowDownLeft
        : ArrowUpRight;
  return (
    <button
      className={"record " + row.status}
      onClick={() => open({ mode: "view", row })}
    >
      <span
        className={
          "glyph " +
          (positive ? "emerald" : row.kind === "transfer" ? "blue" : "amber")
        }
      >
        <Icon size={18} />
      </span>
      <span>
        <b>{n.title(row)}</b>
        <small>
          {row.status === "voided" ? ctx.t("Batal", "Voided") + " · " : ""}
          {kindName(row.kind, ctx.t)} · {n.route(row)}
        </small>
      </span>
      <span>
        <b className={positive ? "positive" : ""}>{amount(row, ctx)}</b>
        <small>{row.day}</small>
      </span>
    </button>
  );
}
export function rate(bps: string | null, ctx: Context) {
  if (ctx.masked) return "••••••";
  if (bps === null) return "—";
  const v = BigInt(bps),
    abs = v < 0n ? -v : v;
  return (
    (v < 0n ? "−" : "") +
    (abs / 100n).toString() +
    ctx.t(",", ".") +
    String(abs % 100n).padStart(2, "0") +
    "%"
  );
}
export function Overview({
  ctx,
  open,
  show,
}: {
  ctx: Context;
  open: Open;
  show: (f: Filters) => void;
}) {
  const { base, t, money, masked } = ctx,
    n = names(ctx);
  const [preset, setPreset] = useState("month"),
    [custom, setCustom] = useState(() => period("month"));
  const { from, to } = preset === "custom" ? custom : period(preset);
  const valid = range.safeParse({ from, to }).success;
  const {
    data: d,
    error,
    refetch,
  } = useQuery({
    queryKey: ["ledger", "overview", base, from, to],
    queryFn: () =>
      request<Dashboard>(base + "/dashboard?from=" + from + "&to=" + to),
    enabled: valid,
    retry: false,
  });
  const max =
    d?.spending.reduce((v, r) => {
      const a = BigInt(r.amount);
      return a > v ? a : v;
    }, 1n) ?? 1n;
  const metrics = [
    ["income", t("Pemasukan", "Income")],
    ["expenses", t("Pengeluaran neto", "Net expenses")],
    ["flow", t("Arus kas", "Cash flow")],
  ] as const;
  return (
    <div className="stack overview">
      <div className="bar period">
        <select
          aria-label={t("Periode", "Period")}
          value={preset}
          onChange={(e) => setPreset(e.target.value)}
        >
          <option value="month">{t("Bulan ini", "This month")}</option>
          <option value="last">{t("Bulan lalu", "Last month")}</option>
          <option value="three">{t("3 bulan", "3 months")}</option>
          <option value="six">{t("6 bulan", "6 months")}</option>
          <option value="year">{t("Tahun ini", "This year")}</option>
          <option value="custom">{t("Pilih tanggal", "Custom dates")}</option>
        </select>
        {preset !== "custom" ? (
          <small>
            {from} – {to} · WIB
          </small>
        ) : (
          <div className="pair">
            {(["from", "to"] as const).map((k) => (
              <label key={k}>
                {k === "from" ? t("Dari", "From") : t("Sampai", "To")}
                <input
                  type="date"
                  value={custom[k]}
                  onChange={(e) =>
                    setCustom({ ...custom, [k]: e.target.value })
                  }
                />
              </label>
            ))}
          </div>
        )}
      </div>
      {!valid ? (
        <p role="alert">
          {t("Pilih rentang 1–366 hari.", "Choose a range of 1–366 days.")}
        </p>
      ) : error ? (
        <p role="alert">
          {issue(error, t)}{" "}
          <Button onClick={() => refetch()}>{t("Coba lagi", "Retry")}</Button>
        </p>
      ) : !d ? (
        <div className="skeleton">{t("Memuat…", "Loading…")}</div>
      ) : (
        <>
          <section className="balance">
            {t(
              "Saldo keluarga saat ini · semua dompet",
              "Current family balance · all wallets",
            )}
            <strong>{money(BigInt(d.current))}</strong>
            <span>
              {t("Saldo pada ", "Balance on ")}
              {to} · {money(BigInt(d.periodEnd))}
            </span>
          </section>
          <div className="metrics">
            {metrics.map(([key, title]) => {
              const v = BigInt(d.summary[key]),
                delta = v - BigInt(d.previous[key]);
              return (
                <div key={key}>
                  <small>{title}</small>
                  <b>{money(v)}</b>
                  <small>
                    {!masked && delta > 0n ? "+" : ""}
                    {money(delta)}
                  </small>
                </div>
              );
            })}
            <div>
              <small>{t("Rasio tabungan", "Savings rate")}</small>
              <b>{rate(d.summary.savingsBps, ctx)}</b>
              <small>
                {t("Sebelumnya ", "Previous ")}
                {rate(d.previous.savingsBps, ctx)}
              </small>
            </div>
          </div>
          <small>
            {t(
              "Perubahan rupiah dibandingkan dengan ",
              "IDR changes compared with ",
            )}
            {d.previousFrom} – {d.previousTo}.{" "}
            {t(
              "Rasio tidak tersedia jika pemasukan nol.",
              "Rate unavailable with no income.",
            )}
          </small>
          <div className="panels">
            <section>
              <h2>{t("Pengeluaran per kategori", "Spending by category")}</h2>
              {!d.spending.length ? (
                <p>
                  {t("Belum ada pengeluaran neto.", "No net spending yet.")}
                </p>
              ) : (
                d.spending.map((r) => (
                  <button
                    className="spending"
                    key={r.category ?? "fee"}
                    onClick={() =>
                      show({
                        from,
                        to,
                        ...(r.category
                          ? { category: r.category }
                          : { kind: "fee" }),
                      })
                    }
                  >
                    <span>{n.category(r.category)}</span>
                    <b>{money(BigInt(r.amount))}</b>
                    {!masked && (
                      <progress
                        aria-label={n.category(r.category)}
                        max={1000}
                        value={Number(
                          (BigInt(r.amount) * 1000n) / max > 0n
                            ? (BigInt(r.amount) * 1000n) / max
                            : 0n,
                        )}
                      />
                    )}
                  </button>
                ))
              )}
            </section>
            <section>
              <div className="bar">
                <h2>{t("Transaksi terbaru", "Recent transactions")}</h2>
                <Button variant="ghost" onClick={() => show({ from, to })}>
                  {t("Semua", "All")}
                  <ChevronRight size={15} />
                </Button>
              </div>
              {!d.recent.length ? (
                <p>
                  {t(
                    "Belum ada transaksi dalam periode ini.",
                    "No transactions in this period yet.",
                  )}
                </p>
              ) : (
                d.recent.map((row) => (
                  <RecordButton key={row.id} {...{ ctx, open, row }} />
                ))
              )}
            </section>
          </div>
          {!masked && (
            <Suspense fallback={<small>{t("Memuat…", "Loading…")}</small>}>
              <DashboardCharts {...{ ctx, from, to, show }} />
            </Suspense>
          )}
        </>
      )}
    </div>
  );
}
