import { Link } from "react-router";
import { growthBps, prior } from "@msf/shared";
import { bounds, reconciled, type Observation } from "@msf/shared/planning";
import { Button } from "../ui";
import { rate } from "../ledger/Overview";
import { Progress } from "./Goals";
import { Spending } from "./Budgets";
import { field, groupName, type Editable } from "./common";

function Compare({ r, ctx, today }: Editable) {
  const { t, money } = ctx;
  const { from, to } = bounds(r.month),
    prev = prior(from, today.startsWith(r.month) ? today : to);
  const labels = {
    income: t("Pemasukan", "Income"),
    expenses: t("Pengeluaran neto", "Net expenses"),
    flow: t("Arus kas", "Cash flow"),
  };
  const classes: Record<string, string> = {
    needs: t("Kebutuhan", "Needs"),
    wants: t("Keinginan", "Wants"),
    goals: t("Tujuan", "Goals"),
    "": t("Tanpa klasifikasi", "Unclassified"),
  };
  const top = r.groups
    .filter((g) => !g.parent && BigInt(g.used) > 0n)
    .sort((a, b) =>
      BigInt(a.used) > BigInt(b.used)
        ? -1
        : BigInt(a.used) < BigInt(b.used)
          ? 1
          : 0,
    )
    .slice(0, 3);
  const delta = BigInt(r.current.expenses) - BigInt(r.previous.expenses);
  return (
    <>
      <small>
        {t("Pembanding", "Comparison")} · {prev.from} – {prev.to}
      </small>
      <div className="metrics">
        {(["income", "expenses", "flow"] as const).map((k) => {
          const v = r.current[k],
            old = r.previous[k],
            growth = growthBps(v, old);
          return (
            <div key={k}>
              <small>{labels[k]}</small>
              <b>{money(BigInt(v))}</b>
              <small>
                {t("Sebelumnya", "Previous")} {money(BigInt(old))}
              </small>
              <small>
                Δ {money(BigInt(v) - BigInt(old))}{" "}
                {growth !== null && " · " + rate(growth, ctx)}
              </small>
            </div>
          );
        })}
        <div>
          <small>{t("Rasio tabungan", "Savings rate")}</small>
          <b>{rate(r.current.savingsBps, ctx)}</b>
          <small>
            {t("Sebelumnya", "Previous")} {rate(r.previous.savingsBps, ctx)}
          </small>
        </div>
      </div>
      <div className="panels">
        <section>
          <h2>{t("Pola belanja", "Spending patterns")}</h2>
          {Object.entries(classes).map(([k, label]) => (
            <div className="bar" key={k}>
              {label}
              <b>
                {money(BigInt(r.classes.find((c) => c.key === k)?.amount ?? 0))}
              </b>
            </div>
          ))}
        </section>
        <section>
          <h2>{t("Pengeluaran terbesar", "Top spending")}</h2>
          {top.map((g) => (
            <div key={g.category} className="bar">
              {groupName(g, t)}
              <b>{money(BigInt(g.used))}</b>
            </div>
          ))}
          <p>
            {delta === 0n
              ? t(
                  "Pengeluaran neto tidak berubah.",
                  "Net expenses are unchanged.",
                )
              : delta > 0n
                ? t("Pengeluaran neto naik ", "Net spending grew by ") +
                  money(delta)
                : t("Pengeluaran neto turun ", "Net spending fell by ") +
                  money(-delta)}
          </p>
        </section>
      </div>
    </>
  );
}
function WalletCheck({ p, w }: { p: Editable; w: Observation }) {
  const { ctx, save, write } = p,
    { t, money } = ctx;
  return (
    <div className="plan-row stack">
      <div className="bar">
        <b>{w.name}</b>
        {money(BigInt(w.balance))}
      </div>
      {w.observed !== null ? (
        <small>
          {t("Aktual", "Observed")} {money(BigInt(w.observed))} ·{" "}
          {reconciled(w)
            ? t("Cocok", "Matched")
            : w.expected !== w.balance
              ? t(
                  "Saldo berubah, periksa ulang",
                  "Balance changed, check again",
                )
              : t("Selisih ", "Difference ") +
                money(BigInt(w.observed) - BigInt(w.balance))}
        </small>
      ) : (
        <small>{t("Belum diperiksa", "Unchecked")}</small>
      )}
      {write && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save({
              action: "reconcile",
              wallet: w.id,
              observed: field(new FormData(e.currentTarget), "observed"),
            });
          }}
        >
          <label>
            {t("Saldo aktual (Rp)", "Observed balance (Rp)")} · {w.name}
            <input
              name="observed"
              required
              pattern="0|-?[1-9][0-9]{0,18}"
              maxLength={20}
            />
          </label>
          <Button variant="outline">
            {t("Cocokkan saldo", "Check balance")}
          </Button>
        </form>
      )}
    </div>
  );
}
function Closing({ p }: { p: Editable }) {
  const { ctx, owner, r, today, save } = p,
    { t } = ctx;
  const checks = [
    t(
      "Transaksi dan duplikat telah diperiksa",
      "Reviewed transactions and duplicates",
    ),
    t("Pemasukan dan pengeluaran sudah benar", "Verified income and expenses"),
    t("Anggaran telah diperiksa", "Reviewed budget"),
    t("Tabungan telah diperiksa", "Reviewed savings"),
    t("Catatan telah dibaca", "Read the notes"),
    t(
      "Saya setuju mengunci bulan ini dan semua bulan sebelumnya",
      "Lock this month and all earlier months",
    ),
  ];
  const ready =
    !r.pending &&
    !r.importCount &&
    r.wallets.every(reconciled) &&
    !!r.notes.length;
  if (!owner || r.closed) return null;
  if (r.month >= today.slice(0, 7))
    return (
      <p>
        {t(
          "Tutup buku tersedia setelah bulan berakhir.",
          "Closing becomes available after month end.",
        )}
      </p>
    );
  if (r.earlier)
    return (
      <Link
        className="plan-link"
        to={"/planning?tab=review&month=" + r.earlier}
      >
        {t("Tutup kembali lebih dahulu", "Reclose first")} · {r.earlier} ›
      </Link>
    );
  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        save({
          action: "close",
          confirm: true,
          transactions: true,
          flow: true,
          budgets: true,
          savings: true,
          notes: true,
        });
      }}
    >
      <h2>{t("Tutup buku", "Close month")}</h2>
      <small>
        {t(
          "Khusus pemilik yang masuk dalam 5 menit terakhir.",
          "Only owners signed in within the last 5 minutes.",
        )}
      </small>
      {!ready && (
        <small>
          {t(
            "Selesaikan tinjauan, cocokkan seluruh dompet, dan tambahkan catatan.",
            "Finish review, match all wallets and add a note.",
          )}
        </small>
      )}
      {checks.map((v, i) => (
        <label className="check" key={i}>
          <input type="checkbox" required />
          {v}
        </label>
      ))}
      <Button disabled={!ready}>{t("Kunci bulan", "Lock month")}</Button>
    </form>
  );
}
export default function Review(p: Editable) {
  const { ctx, write, save, r } = p,
    { t } = ctx;
  return (
    <>
      <Compare {...p} />
      <div className="panels">
        <Spending {...p} />
        <section className="stack">
          <h2>{t("Target tabungan", "Savings goals")}</h2>
          {r.goals.length ? (
            r.goals.map((g) => <Progress ctx={ctx} r={r} g={g} key={g.id} />)
          ) : (
            <small>{t("Belum ada target.", "No goals yet.")}</small>
          )}
        </section>
      </div>
      <div className="panels">
        <section className="stack">
          <h2>{t("Rekonsiliasi dompet", "Wallet reconciliation")}</h2>
          <small>
            {t(
              "Bandingkan dengan saldo akhir pada mutasi rekening atau uang tunai. Selisih tidak mengubah saldo.",
              "Compare against the closing statement or cash count. Differences leave balances unchanged.",
            )}
          </small>
          {r.wallets.length ? (
            r.wallets.map((w) => <WalletCheck p={p} key={w.id} w={w} />)
          ) : (
            <small>
              {t("Tidak ada dompet untuk diperiksa.", "No wallets to check.")}
            </small>
          )}
        </section>
        <div className="stack">
          <section className="panel stack">
            <h2>
              {t("Tertunda hingga akhir bulan", "Pending through month end")}
            </h2>
            <small>
              {r.pending} {t("transaksi", "transactions")} · {r.importCount}{" "}
              {t("impor tertunda", "pending imports")}
            </small>
            {!!r.pending && write && (
              <Link className="plan-link" to="/agents">
                {t("Tinjau draf agen", "Review agent drafts")} ›
              </Link>
            )}
            {!!r.importCount && write && (
              <Link className="plan-link" to="/imports">
                {t("Tinjau impor", "Review imports")} ›
              </Link>
            )}
            {r.imports.map((b) => (
              <div key={b.id}>
                <b>{b.filename}</b>
                {write && (p.owner || ctx.session.id === b.actor) && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save({ action: "discard", batch: b.id, confirm: true });
                    }}
                  >
                    <label className="check">
                      <input type="checkbox" required />
                      {t(
                        "Hapus seluruh pratinjau ini, termasuk baris bulan lain",
                        "Discard this entire preview including rows in other months",
                      )}
                    </label>
                    <Button variant="danger">
                      {t("Hapus pratinjau", "Discard preview")}
                    </Button>
                  </form>
                )}
              </div>
            ))}
          </section>
          <section className="panel stack">
            <h2>{t("Catatan keluarga", "Family notes")}</h2>
            {r.notes.map((n, i) => (
              <div key={i} className="plan-row">
                <small>
                  {n.name} ·{" "}
                  {new Date(n.created * 1000).toLocaleString(
                    t("id-ID", "en-GB"),
                    { timeZone: "Asia/Jakarta" },
                  )}{" "}
                  WIB
                </small>
                <div>{n.message}</div>
              </div>
            ))}
            {write && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save({
                    action: "note",
                    message: field(new FormData(e.currentTarget), "message"),
                  });
                }}
              >
                <label>
                  {t("Catatan bulanan", "Monthly note")}
                  <textarea name="message" required maxLength={500} />
                </label>
                <Button>{t("Tambah catatan", "Add note")}</Button>
              </form>
            )}
          </section>
          <Closing p={p} />
        </div>
      </div>
    </>
  );
}
