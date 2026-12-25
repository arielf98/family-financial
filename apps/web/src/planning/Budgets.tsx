import { useState } from "react";
import { bounds, envelopes } from "@msf/shared/planning";
import { Button } from "../ui";
import {
  currency,
  field,
  groupName,
  Meter,
  type Editable,
  type Panel,
} from "./common";

export function Spending({ ctx, r, show }: Panel) {
  const { t, money } = ctx,
    { from, to } = bounds(r.month);
  const title = t("Anggaran bulanan", "Monthly budget");
  const rows = r.groups.filter((g) => g.amount !== null || g.used !== "0");
  const name = (id: string) =>
    groupName(
      r.groups.find((g) => g.category === id)!,
      t,
    );
  return (
    <section className="panel stack">
      <h2>{title}</h2>
      <Meter
        ctx={ctx}
        title={title}
        used={r.current.expenses}
        cap={r.overall}
      />
      <small>
        {t("Alokasi kategori", "Category allocations")} ·{" "}
        {money(BigInt(r.allocated))} · {t("Biaya transfer", "Transfer fees")}{" "}
        {money(BigInt(r.fees))}
      </small>
      <small>
        {t(
          "Pengeluaran neto mencakup biaya transfer dan dikurangi pengembalian dana. Alokasi anak termasuk dalam batas induk.",
          "Net spending includes transfer fees and deducts refunds. A parent limit includes child allocations.",
        )}
      </small>
      {rows
        .sort(
          (a, b) =>
            name(a.parent ?? a.category).localeCompare(
              name(b.parent ?? b.category),
            ) || Number(!!a.parent) - Number(!!b.parent),
        )
        .map((g) => (
          <div className="plan-row" key={g.category}>
            <button
              className="plan-link"
              onClick={() =>
                show({ from, to, category: g.category, metric: "expenses" })
              }
            >
              {g.parent && name(g.parent) + " / "}
              {name(g.category)} ›
            </button>
            <Meter
              ctx={ctx}
              title={name(g.category)}
              used={g.used}
              cap={g.amount}
            />
          </div>
        ))}
    </section>
  );
}
export default function Budgets(p: Editable) {
  const { ctx, r, save, owner } = p,
    { t, money } = ctx;
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      r.groups
        .filter((g) => g.amount !== null)
        .map((g) => [g.category, g.amount!]),
    ),
  );
  const items = Object.entries(values).flatMap(([category, amount]) =>
    amount ? [{ category, amount }] : [],
  );
  const allocated = envelopes(items, r.groups);
  const available = r.groups.filter((g) => !g.archived);
  const name = (id: string) =>
    groupName(
      r.groups.find((g) => g.category === id)!,
      t,
    );
  return (
    <div className={owner ? "panels" : "stack"}>
      <Spending {...p} />
      {owner && (
        <div className="stack">
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              save({
                action: "budget",
                overall:
                  field(new FormData(e.currentTarget), "overall") || null,
                items,
              });
            }}
          >
            <h2>{t("Atur batas", "Set limits")}</h2>
            <label>
              {t("Batas bulanan (Rp)", "Monthly limit (Rp)")}
              <input
                {...currency}
                name="overall"
                defaultValue={r.overall ?? ""}
              />
            </label>
            <small>
              {t(
                "Gunakan rupiah bulat. Kosong atau nol berarti tanpa batas. Hapus nominal untuk melepas alokasi.",
                "Use whole rupiah. Blank or zero means no limit. Clear a field to remove the allocation.",
              )}
            </small>
            <label>
              {t("Tambah kategori", "Add category")}
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value)
                    setValues({ ...values, [e.target.value]: "" });
                }}
              >
                <option value="">
                  {t("Pilih kategori…", "Choose category…")}
                </option>
                {available
                  .filter((g) => !(g.category in values))
                  .map((g) => (
                    <option key={g.category} value={g.category}>
                      {g.parent && name(g.parent) + " / "}
                      {name(g.category)}
                    </option>
                  ))}
              </select>
            </label>
            {Object.keys(values).map((id) => {
              const g = r.groups.find((c) => c.category === id)!;
              return (
                <label key={id}>
                  {g.parent && name(g.parent) + " / "}
                  {name(id)} (Rp)
                  <input
                    {...currency}
                    value={values[id]}
                    onChange={(e) => {
                      if (/^([1-9][0-9]*|0)?$/.test(e.target.value))
                        setValues({ ...values, [id]: e.target.value });
                    }}
                  />
                </label>
              );
            })}
            {allocated === null ? (
              <span role="alert">
                {t(
                  "Jumlah batas anak melebihi batas induk.",
                  "Child allocations exceed their parent limit.",
                )}
              </span>
            ) : (
              <b>
                {t("Total alokasi", "Total allocated")} ·{" "}
                {money(BigInt(allocated))}
              </b>
            )}
            <Button disabled={allocated === null}>
              {t("Simpan anggaran", "Save budget")}
            </Button>
          </form>
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              save({ action: "copy", confirm: true });
            }}
          >
            <label className="check">
              <input type="checkbox" required />
              {t(
                "Ganti semua batas bulan ini dengan anggaran ",
                "Replace all limits for this month with the budget from ",
              )}
              {bounds(r.month).previous}
            </label>
            <Button variant="outline">
              {t("Salin bulan lalu", "Copy last month")}
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
