import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
} from "recharts";
import {
  dimensions,
  growthBps,
  range,
  type Analysis,
  type AnalyticInput,
  type Dimension,
  type Metric,
  type Filters,
} from "@msf/shared";
import { Button } from "../ui";
import { request } from "../api";
import { names, issue, period, type Context } from "./model";
import { rate } from "./Overview";

const palette = [
  "#047857",
  "#d97706",
  "#0891b2",
  "#7c3aed",
  "#d44c67",
  "#2563eb",
  "#71717a",
  "#65a30d",
];
type Props = { ctx: Context; show: (filters: Filters) => void };
export default function Analytics({ ctx, show }: Props) {
  const { t, base, money, masked } = ctx;
  const [dates, setDates] = useState(() => period("three")),
    [interval, setInterval] = useState<AnalyticInput["interval"]>("month");
  const [metric, setMetric] = useState<Metric>("expenses"),
    [dimension, setDimension] = useState<Dimension>("category");
  const { from, to } = dates;
  const valid = range.safeParse({ from, to }).success;
  const query = new URLSearchParams({
    from,
    to,
    metric,
    dimension,
    interval,
  }).toString();
  const { data, error, refetch } = useQuery({
    queryKey: ["ledger", "analytics", base, query],
    queryFn: () => request<Analysis>(base + "/analytics?" + query),
    enabled: valid,
    retry: false,
  });
  const labels = {
    income: t("Pemasukan", "Income"),
    expenses: t("Pengeluaran neto", "Net spending"),
    flow: t("Arus kas", "Net cash flow"),
    balance: t("Saldo akhir", "Closing balance"),
    savingsBps: t("Rasio tabungan", "Savings rate"),
  };
  const areas = {
    category: t("Kategori", "Category"),
    subcategory: t("Subkategori", "Subcategory"),
    wallet: t("Dompet", "Wallet"),
    member: t("Anggota", "Member"),
    merchant: t("Pedagang", "Merchant"),
    classification: t("Klasifikasi", "Classification"),
    recurrence: t("Frekuensi pemasukan", "Income frequency"),
  };
  const n = names(ctx);
  function group(key: string) {
    if (!key)
      return dimension === "category" || dimension === "subcategory"
        ? t("Biaya transfer", "Transfer fee")
        : t("Belum ditandai", "Unspecified");
    switch (dimension) {
      case "wallet":
        return n.wallet(key);
      case "member":
        return n.person(key);
      case "category":
      case "subcategory":
        return n.category(key);
      case "classification":
        return key === "needs"
          ? t("Kebutuhan", "Needs")
          : key === "wants"
            ? t("Keinginan", "Wants")
            : t("Tujuan", "Goals");
      case "recurrence":
        return key === "regular"
          ? t("Rutin", "Recurring")
          : t("Sekali", "One-time");
      default:
        return key;
    }
  }
  const metrics = ["income", "expenses", "flow"] as const;
  const [trend, setTrend] = useState<"flow" | "balance" | "savingsBps">("flow");
  const series =
    data?.points.map((p) => ({
      ...p,
      inc: Number(p.income),
      exp: Number(p.expenses),
      net: Number(p.flow),
      endValue: Number(p.balance),
      ratio: p.savingsBps === null ? null : Number(p.savingsBps) / 100,
    })) ?? [];
  const slices =
    data?.groups.map((g, i) => ({
      ...g,
      name: group(g.key),
      size: Number(g.amount),
      fill: palette[i % palette.length],
    })) ?? [];
  const drill = (key: string) =>
    show({ from, to, metric, dimension, group: key });
  const fmt = (v: string) => money(BigInt(v));
  function change(v: string, old: string) {
    const delta = BigInt(v) - BigInt(old);
    const percent = growthBps(v, old);
    return (
      (delta > 0n && !masked ? "+" : "") +
      money(delta) +
      (percent !== null && !masked ? " · " + rate(percent, ctx) : "")
    );
  }
  return (
    <div className="stack analytics">
      <div className="panel filter-grid">
        <label>
          {t("Rentang", "Range")}
          <select
            value={
              ["month", "last", "three", "six", "year"].find(
                (p) => period(p).from === from && period(p).to === to,
              ) ?? "custom"
            }
            onChange={(e) => {
              if (e.target.value !== "custom") setDates(period(e.target.value));
            }}
          >
            <option value="month">{t("Bulan ini", "This month")}</option>
            <option value="last">{t("Bulan lalu", "Last month")}</option>
            <option value="three">{t("3 bulan", "3 months")}</option>
            <option value="six">{t("6 bulan", "6 months")}</option>
            <option value="year">{t("Tahun ini", "This year")}</option>
            <option value="custom" disabled>
              {t("Kustom", "Custom")}
            </option>
          </select>
        </label>
        <label>
          {t("Dari", "From")}
          <input
            type="date"
            value={from}
            onChange={(e) => setDates({ from: e.target.value, to })}
          />
        </label>
        <label>
          {t("Sampai", "To")}
          <input
            type="date"
            value={to}
            onChange={(e) => setDates({ from, to: e.target.value })}
          />
        </label>
        <label>
          {t("Interval", "Interval")}
          <select
            value={interval}
            onChange={(e) =>
              setInterval(e.target.value as AnalyticInput["interval"])
            }
          >
            <option value="day">{t("Harian", "Daily")}</option>
            <option value="week">{t("Mingguan", "Weekly")}</option>
            <option value="month">{t("Bulanan", "Monthly")}</option>
            <option value="year">{t("Tahunan", "Yearly")}</option>
          </select>
        </label>
      </div>
      {!valid ? (
        <p role="alert">{t("Pilih 1–366 hari.", "Choose 1–366 days.")}</p>
      ) : error ? (
        <p role="alert">
          {error.message === "NARROW_PERIOD"
            ? t(
                "Terlalu banyak kelompok. Perpendek periode.",
                "Too many groups. Shorten the period.",
              )
            : issue(error, t)}{" "}
          <Button onClick={() => refetch()}>{t("Coba lagi", "Retry")}</Button>
        </p>
      ) : !data ? (
        <p>{t("Memuat…", "Loading…")}</p>
      ) : (
        <>
          <div className="metrics">
            {metrics.map((k) => (
              <div key={k}>
                <small>{labels[k]}</small>
                <b>{fmt(data.current[k])}</b>
                <small>{change(data.current[k], data.previous[k])}</small>
              </div>
            ))}
            <div>
              <small>{labels.savingsBps}</small>
              <b>{rate(data.current.savingsBps, ctx)}</b>
              <small>
                {t("Sebelumnya", "Previous")}{" "}
                {rate(data.previous.savingsBps, ctx)}
              </small>
            </div>
          </div>
          <small>
            {t("Perubahan dibandingkan dengan", "Changes compared with")}{" "}
            {data.previousFrom} – {data.previousTo} · WIB
          </small>
          {masked ? (
            <p className="panel">
              {t(
                "Tampilkan saldo untuk membuka grafik.",
                "Reveal balances to view charts.",
              )}
            </p>
          ) : (
            <>
              <section className="panel stack">
                <div className="bar">
                  <h2>{t("Tren keluarga", "Family trends")}</h2>
                  <select
                    aria-label={t("Grafik", "Chart")}
                    value={trend}
                    onChange={(e) => setTrend(e.target.value as typeof trend)}
                  >
                    {(["flow", "balance", "savingsBps"] as const).map((k) => (
                      <option key={k} value={k}>
                        {labels[k]}
                      </option>
                    ))}
                  </select>
                </div>
                {trend === "flow" && (
                  <div className="chart-key">
                    {metrics.map((k, i) => (
                      <span key={k}>
                        <i style={{ background: palette[i] }} />
                        {labels[k]}
                      </span>
                    ))}
                  </div>
                )}
                <div className="plot">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={series}
                      onClick={(state) => {
                        const p = series[Number(state.activeTooltipIndex)];
                        if (p)
                          show({
                            from: p.start,
                            to: p.end,
                            metric: trend === "balance" ? undefined : "flow",
                          });
                      }}
                    >
                      <CartesianGrid stroke="var(--line)" vertical={false} />
                      <XAxis
                        dataKey="start"
                        minTickGap={18}
                        fontSize={11}
                        stroke="var(--soft)"
                      />
                      <YAxis
                        width={52}
                        tickFormatter={(v) =>
                          new Intl.NumberFormat(t("id-ID", "en-GB"), {
                            notation: "compact",
                          }).format(v) + (trend === "savingsBps" ? "%" : "")
                        }
                        fontSize={11}
                        stroke="var(--soft)"
                      />
                      <Tooltip
                        content={({ payload }) => {
                          const p = payload?.[0]?.payload;
                          return p ? (
                            <div className="hint">
                              {p.start} – {p.end}
                              {metrics.map((k) => (
                                <div key={k}>
                                  {labels[k]} · {fmt(p[k])}
                                </div>
                              ))}
                              <div>
                                {labels.balance} · {fmt(p.balance)}
                              </div>
                              <div>
                                {labels.savingsBps} · {rate(p.savingsBps, ctx)}
                              </div>
                            </div>
                          ) : null;
                        }}
                      />
                      {trend === "flow" ? (
                        <>
                          <Bar
                            dataKey="inc"
                            fill={palette[0]}
                            isAnimationActive={false}
                          />
                          <Bar
                            dataKey="exp"
                            fill={palette[1]}
                            isAnimationActive={false}
                          />
                          <Line
                            dataKey="net"
                            stroke={palette[2]}
                            strokeWidth={3}
                            isAnimationActive={false}
                          />
                        </>
                      ) : (
                        <Line
                          dataKey={trend === "balance" ? "endValue" : "ratio"}
                          stroke={palette[0]}
                          strokeWidth={3}
                          isAnimationActive={false}
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <small>
                  {t(
                    "Rata-rata pengeluaran per hari",
                    "Average spending per day",
                  )}{" "}
                  {fmt(data.daily)} · {t("per bulan", "per month")}{" "}
                  {fmt(data.monthly)}
                </small>
                <details>
                  <summary>
                    {t("Rincian per periode", "Period details")}
                  </summary>
                  <div className="scroll-review">
                    {series.map((p, i) => (
                      <div key={p.start} className="point">
                        <b>
                          {p.start} – {p.end}
                        </b>
                        {metrics.map((k) => (
                          <button
                            key={k}
                            onClick={() =>
                              show({ from: p.start, to: p.end, metric: k })
                            }
                          >
                            {labels[k]} · {fmt(p[k])}{" "}
                            {i > 0 && (
                              <small>{change(p[k], series[i - 1]![k])}</small>
                            )}
                          </button>
                        ))}
                        <small>
                          {labels.balance} · {fmt(p.balance)} ·{" "}
                          {labels.savingsBps} {rate(p.savingsBps, ctx)}
                        </small>
                      </div>
                    ))}
                  </div>
                </details>
              </section>
              <section className="panel stack">
                <h2>{t("Rincian transaksi", "Transaction breakdown")}</h2>
                <div className="pair">
                  <label>
                    {t("Ukuran", "Measure")}
                    <select
                      value={metric}
                      onChange={(e) => {
                        setMetric(e.target.value as Metric);
                        setDimension("category");
                      }}
                    >
                      {metrics.map((k) => (
                        <option key={k} value={k}>
                          {labels[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Kelompok", "Group by")}
                    <select
                      value={dimension}
                      onChange={(e) =>
                        setDimension(e.target.value as Dimension)
                      }
                    >
                      {dimensions
                        .filter((k) =>
                          k === "recurrence"
                            ? metric === "income"
                            : k !== "classification" || metric === "expenses",
                        )
                        .map((k) => (
                          <option key={k} value={k}>
                            {areas[k]}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                {!slices.length ? (
                  <p>
                    {t(
                      "Belum ada transaksi yang sesuai.",
                      "No matching transactions.",
                    )}
                  </p>
                ) : (
                  <div className="breakdown">
                    {slices.every((g) => g.size >= 0) &&
                      slices.some((g) => g.size > 0) && (
                        <div className="plot">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={slices}
                                dataKey="size"
                                nameKey="name"
                                innerRadius="56%"
                                outerRadius="90%"
                                isAnimationActive={false}
                                onClick={(_, i) => drill(slices[i]!.key)}
                              />
                              <Tooltip
                                content={({ payload }) => {
                                  const g = payload?.[0]?.payload;
                                  return g ? (
                                    <div className="hint">
                                      {g.name} · {fmt(g.amount)}
                                    </div>
                                  ) : null;
                                }}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    <div className="scroll-review">
                      {slices.map((g) => (
                        <button
                          key={g.key}
                          className="slice"
                          onClick={() => drill(g.key)}
                        >
                          <span>
                            <i style={{ background: g.fill }} />
                            {g.name}
                          </span>
                          <b>{fmt(g.amount)} ›</b>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
