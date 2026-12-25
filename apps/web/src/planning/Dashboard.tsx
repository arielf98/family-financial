import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  Tooltip,
  PieChart,
  Pie,
} from "recharts";
import { growthBps, type Analysis, type Filters } from "@msf/shared";
import { status, usage } from "@msf/shared/planning";
import { request } from "../api";
import { names, issue, type Context } from "../ledger/model";
import { rate } from "../ledger/Overview";
import { useMonth, Meter, groupName, stateName } from "./common";
import "./style.css";
const colors = [
  "#047857",
  "#d97706",
  "#0891b2",
  "#7c3aed",
  "#d44c67",
  "#2563eb",
  "#71717a",
  "#65a30d",
];
export default function Dashboard({
  ctx,
  from,
  to,
  show,
}: {
  ctx: Context;
  from: string;
  to: string;
  show: (f: Filters) => void;
}) {
  const { base, t, money } = ctx,
    m = to.slice(0, 7);
  const plan = useMonth(base, m),
    r = plan.data;
  const interval = from.slice(0, 7) === m ? "day" : "month";
  const query = new URLSearchParams({
    from,
    to,
    metric: "expenses",
    dimension: "category",
    interval,
  }).toString();
  const { data, error } = useQuery({
    queryKey: ["ledger", "analytics", base, query],
    queryFn: () => request<Analysis>(base + "/analytics?" + query),
    retry: false,
  });
  const title = t("Anggaran", "Budget") + " · " + m;
  const n = names(ctx);
  const slices =
    data?.groups
      .filter((g) => g.amount !== "0")
      .map((g, i) => ({
        ...g,
        name: n.category(g.key || null),
        size: Number(g.amount),
        fill: colors[i % colors.length],
      })) ?? [];
  const donut = !!slices.length && slices.every((g) => g.size > 0);
  const inc = t("Pemasukan", "Income"),
    exp = t("Pengeluaran neto", "Net expenses");
  const series = data?.points.map((p) => ({
    ...p,
    inc: Number(p.income),
    exp: Number(p.expenses),
    label: interval === "day" ? p.start.slice(8) : p.start.slice(0, 7),
  }));
  const change =
    data && growthBps(data.current.expenses, data.previous.expenses);
  const drill = (key: string) =>
    show({ from, to, metric: "expenses", dimension: "category", group: key });
  return (
    <div className="panels">
      <section className="stack">
        <Link className="plan-link" to={"/planning?month=" + m}>
          {title} ›
        </Link>
        {plan.error ? (
          <p role="alert">{issue(plan.error, t)}</p>
        ) : (
          r && (
            <>
              <Meter
                ctx={ctx}
                title={title}
                cap={r.overall}
                used={r.current.expenses}
              />
              <small>
                {t(
                  "Bulan penuh yang memuat tanggal akhir periode.",
                  "Full month containing the end date.",
                )}
              </small>
              {r.groups
                .filter((g) =>
                  ["near", "reached", "over"].includes(
                    status(g.used, g.amount),
                  ),
                )
                .map((g) => (
                  <small key={g.category}>
                    {groupName(g, t)} · {stateName(g.used, g.amount, t)} ·{" "}
                    {rate(usage(g.used, g.amount), ctx)}
                  </small>
                ))}
              <Link
                className="plan-link"
                to={"/planning?tab=review&month=" + m}
              >
                {t("Tinjauan bulanan", "Monthly review")} ›
              </Link>
            </>
          )
        )}
      </section>
      <section>
        <h2>
          {t("Arus kas", "Cash flow")} ·{" "}
          {interval === "day" ? t("harian", "daily") : t("bulanan", "monthly")}
        </h2>
        {error ? (
          <p role="alert">{issue(error, t)}</p>
        ) : (
          data && (
            <>
              <div className="chart-key">
                <span>
                  <i style={{ background: "#047857" }} />
                  {inc}
                </span>
                <span>
                  <i style={{ background: "#d97706" }} />
                  {exp}
                </span>
              </div>
              <div className="plot">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series}>
                    <CartesianGrid vertical={false} stroke="var(--line)" />
                    <XAxis
                      dataKey="label"
                      stroke="var(--soft)"
                      minTickGap={14}
                    />
                    <Bar
                      dataKey="inc"
                      name={inc}
                      fill="#047857"
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="exp"
                      name={exp}
                      fill="#d97706"
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                    <Tooltip
                      content={({ payload }) => {
                        const v = payload?.[0]?.payload;
                        return v ? (
                          <div className="hint">
                            {v.start} – {v.end}
                            <br />
                            {inc} · {money(BigInt(v.income))}
                            <br />
                            {exp} · {money(BigInt(v.expenses))}
                          </div>
                        ) : null;
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {change != null && (
                <small>
                  {t(
                    "Perubahan pengeluaran terhadap periode sebelumnya",
                    "Spending change from prior period",
                  )}{" "}
                  · {rate(change, ctx)}
                </small>
              )}
            </>
          )
        )}
      </section>
      {donut && data && (
        <section className="period-donut">
          <div className="breakdown">
            <div className="plot">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="size"
                    nameKey="name"
                    innerRadius="63%"
                    outerRadius="90%"
                    isAnimationActive={false}
                    onClick={(_, i) => drill(slices[i]!.key)}
                  />
                  <Tooltip
                    content={({ payload }) => {
                      const v = payload?.[0]?.payload;
                      return v ? (
                        <div className="hint">
                          {v.name} · {money(BigInt(v.amount))}
                        </div>
                      ) : null;
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="scroll-review">
              <h2>{t("Porsi pengeluaran", "Spending shares")}</h2>
              {slices.map((g) => (
                <button
                  key={g.key}
                  className="slice"
                  onClick={() => drill(g.key)}
                >
                  <span>
                    <i style={{ background: g.fill }} />
                    {g.name} ·{" "}
                    {rate(usage(g.amount, data.current.expenses), ctx)}
                  </span>
                  <b>{money(BigInt(g.amount))} ›</b>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
