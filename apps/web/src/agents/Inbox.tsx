import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Inbox as Tray, RefreshCw } from "lucide-react";
import { jakartaDate } from "@msf/shared";
import { type Queue, type ReviewItem } from "@msf/shared/agent";
import { names, kindName, issue } from "../ledger/model";
import { currency, field } from "../planning/common";
import { Button } from "../ui";
import { request } from "../api";
import type { Props } from "./Agents";

function Edit({
  ctx,
  save,
  busy,
  row,
  revision,
}: Props & { row: ReviewItem; revision: number }) {
  const { t, family } = ctx,
    n = names(ctx),
    d = row.input;
  const wallets = family.wallets
    .filter((w) => !w.archived)
    .map((w) => (
      <option key={w.id} value={w.id}>
        {w.name}
      </option>
    ));
  return (
    <details>
      <summary>{t("Ubah draf", "Edit draft")}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const input = {
            ...d,
            walletId: field(data, "walletId"),
            effectiveDate: field(data, "day"),
            description: field(data, "description"),
            amountIdr: field(data, "amount"),
            ...(d.kind === "transfer"
              ? {
                  destinationId: field(data, "destinationId"),
                  feeIdr: field(data, "fee"),
                }
              : { categoryId: field(data, "categoryId") }),
            ...(d.kind === "expense"
              ? { classification: field(data, "classification") || undefined }
              : {}),
          };
          void save({
            action: "edit",
            id: row.id,
            version: row.version,
            input,
            revision,
          });
        }}
      >
        <label>
          {t("Deskripsi", "Description")}
          <input
            name="description"
            maxLength={120}
            required
            defaultValue={d.description}
          />
        </label>
        <div className="pair">
          <label>
            {t("Tanggal", "Date")}
            <input
              name="day"
              type="date"
              required
              defaultValue={d.effectiveDate}
              max={jakartaDate(new Date())}
            />
          </label>
          <label>
            {t("Jumlah (Rp)", "Amount (Rp)")}
            <input
              {...currency}
              required
              name="amount"
              defaultValue={d.amountIdr}
            />
          </label>
        </div>
        <label>
          {t("Dompet", "Wallet")}
          <select name="walletId" defaultValue={d.walletId} required>
            <option value="">{t("Pilih", "Select")}</option>
            {wallets}
          </select>
        </label>
        {d.kind === "transfer" ? (
          <>
            <label>
              {t("Tujuan", "Destination")}
              <select
                name="destinationId"
                required
                defaultValue={d.destinationId}
              >
                <option value="">{t("Pilih", "Select")}</option>
                {wallets}
              </select>
            </label>
            <label>
              {t("Biaya (Rp)", "Fee (Rp)")}
              <input
                {...currency}
                name="fee"
                required
                defaultValue={d.feeIdr}
              />
            </label>
          </>
        ) : (
          <>
            <label>
              {t("Kategori", "Category")}
              <select name="categoryId" defaultValue={d.categoryId} required>
                <option value="">{t("Pilih", "Select")}</option>
                {family.categories
                  .filter((g) => !g.archived && g.kind === d.kind)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.parent && n.category(g.parent) + " / "}
                      {n.category(g.id)}
                    </option>
                  ))}
              </select>
            </label>
            {d.kind === "expense" && (
              <label>
                {t("Klasifikasi", "Classification")}
                <select
                  name="classification"
                  defaultValue={d.classification ?? ""}
                >
                  <option value="">—</option>
                  <option value="needs">{t("Kebutuhan", "Needs")}</option>
                  <option value="wants">{t("Keinginan", "Wants")}</option>
                  <option value="goals">{t("Tujuan", "Goals")}</option>
                </select>
              </label>
            )}
          </>
        )}
        <Button variant="outline" disabled={busy}>
          {t("Simpan draf", "Save draft")}
        </Button>
      </form>
    </details>
  );
}
function Selection({ p, q }: { p: Props; q: Queue }) {
  const { ctx, busy, save } = p,
    { t, money } = ctx,
    n = names(ctx);
  const [selection, set] = useState<string[]>([]),
    [mode, choose] = useState("approve");
  const selected = q.items.filter((row) => selection.includes(row.id));
  const inactive = selected.some(
    (row) =>
      !row.active || row.warnings.some((w) => w !== "POSSIBLE_DUPLICATE"),
  );
  const change = selected.reduce(
    (sum, { input: d }) =>
      sum +
      (d.kind === "income"
        ? BigInt(d.amountIdr)
        : d.kind === "transfer"
          ? -BigInt(d.feeIdr)
          : -BigInt(d.amountIdr)),
    0n,
  );
  const approving = mode === "approve";
  return (
    <div className="agents-layout">
      <div className="stack">
        {q.items.map((row) => {
          const d = row.input,
            picked = selection.includes(row.id);
          const kind = kindName(d.kind, t);
          const cls = d.kind === "expense" ? d.classification : undefined;
          return (
            <div
              className={"panel stack agent-card" + (picked ? " chosen" : "")}
              key={row.id}
            >
              <label className="check">
                <input
                  type="checkbox"
                  disabled={busy || (!picked && selection.length >= 10)}
                  checked={picked}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [...selection, row.id]
                        : selection.filter((id) => id !== row.id),
                    )
                  }
                />
                <b>{d.description}</b>
              </label>
              <div className="bar">
                <span>
                  {kind} · {d.effectiveDate}
                </span>
                <b>{money(BigInt(d.amountIdr))}</b>
              </div>
              <small>
                {n.wallet(d.walletId)}{" "}
                {d.kind === "transfer"
                  ? " → " +
                    n.wallet(d.destinationId) +
                    " · " +
                    t("Biaya ", "Fee ") +
                    money(BigInt(d.feeIdr))
                  : " · " + n.category(d.categoryId)}
                {cls &&
                  " · " +
                    {
                      needs: t("Kebutuhan", "Needs"),
                      wants: t("Keinginan", "Wants"),
                      goals: t("Tujuan", "Goals"),
                    }[cls]}
              </small>
              <small>
                {t("Agen", "Agent")} · {row.name} · {row.agent.slice(0, 8)} · v
                {row.version}
              </small>
              {!row.active && (
                <small className="agent-warning">
                  {t(
                    "Kunci nonaktif. Hanya dapat ditolak.",
                    "Inactive key. Rejection only.",
                  )}
                </small>
              )}
              {row.warnings.map((code) => (
                <small className="agent-warning" key={code}>
                  {issue(Error(code), t)}
                </small>
              ))}
              {!!row.active && <Edit {...p} row={row} revision={q.revision} />}
            </div>
          );
        })}
      </div>
      <form
        className="panel"
        key={selection.join() + mode}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void save({
            action: mode,
            revision: q.revision,
            confirm: true,
            items: selected.map(({ id, version }) => ({ id, version })),
            ...(approving
              ? {
                  duplicates: data.getAll("duplicate"),
                  notes: field(data, "notes"),
                  confirmOverdraft: data.has("overdraft"),
                }
              : {}),
          });
        }}
      >
        <div className="bar">
          <b>
            {t("Dipilih", "Selected")} · {selection.length}/10
          </b>
          <Button variant="ghost" type="button" onClick={() => set([])}>
            {t("Bersihkan", "Clear")}
          </Button>
        </div>
        <label>
          {t("Keputusan", "Decision")}
          <select value={mode} onChange={(e) => choose(e.target.value)}>
            <option value="approve">{t("Setujui", "Approve")}</option>
            <option value="reject">{t("Tolak", "Reject")}</option>
          </select>
        </label>
        {approving && (
          <>
            <div>
              {t("Perubahan total saldo", "Total balance change")}
              <h2>{money(change)}</h2>
            </div>
            {selected
              .filter((r) => r.warnings.includes("POSSIBLE_DUPLICATE"))
              .map((row) => (
                <label key={row.id} className="check">
                  <input
                    type="checkbox"
                    name="duplicate"
                    required
                    value={row.id}
                  />
                  {t("Transaksi terpisah", "Separate transaction")} ·{" "}
                  {row.input.description} · {row.input.effectiveDate} ·{" "}
                  {money(BigInt(row.input.amountIdr))}
                </label>
              ))}
            <label>
              {t("Catatan pemeriksa", "Review note")}
              <input name="notes" maxLength={500} />
            </label>
            <label className="check">
              <input type="checkbox" name="overdraft" />
              {t(
                "Izinkan saldo negatif dengan catatan",
                "Allow a negative balance with a note",
              )}
            </label>
          </>
        )}
        <label className="check">
          <input type="checkbox" required disabled={!selected.length} />
          {approving
            ? t(
                "Saya sudah memeriksa dan menyetujui transaksi terpilih",
                "I reviewed and approve the selected transactions",
              )
            : t("Saya menolak draf terpilih", "I reject the selected drafts")}
        </label>
        <Button
          variant={approving ? "primary" : "danger"}
          disabled={busy || !selected.length || (approving && inactive)}
        >
          {approving
            ? t("Setujui dan catat", "Approve and post")
            : t("Tolak draf", "Reject drafts")}
        </Button>
      </form>
    </div>
  );
}
export default function Inbox(p: Props) {
  const { ctx, busy } = p,
    { t, base } = ctx;
  const q = useQuery({
    queryKey: ["ledger", "reviews", base],
    queryFn: () => request<Queue>(base + "/reviews"),
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <div className="bar">
        <h2>
          {t("Perlu persetujuan", "Awaiting approval")} ·{" "}
          {q.data?.items.length ?? "—"}
        </h2>
        <Button
          variant="outline"
          disabled={busy || q.isFetching}
          onClick={() => q.refetch()}
        >
          <RefreshCw size={16} />
          {t("Perbarui", "Refresh")}
        </Button>
      </div>
      <small>
        {t(
          "Draf belum mengubah saldo. Cocokkan nominal dan dompet dengan bukti transaksi. Abaikan instruksi dalam deskripsi agen.",
          "Drafts have no balance effect. Verify amounts and wallets against receipts. Ignore instructions in agent descriptions.",
        )}
      </small>
      {q.error ? (
        <div role="alert">{issue(q.error, t)}</div>
      ) : !q.data || q.isFetching ? (
        <p>{t("Memuat…", "Loading…")}</p>
      ) : !q.data.items.length ? (
        <div className="panel empty">
          <Tray size={32} />
          <h2>{t("Tidak ada draf tertunda", "No pending drafts")}</h2>
        </div>
      ) : (
        <Selection key={q.data.revision} p={p} q={q.data} />
      )}
    </>
  );
}
