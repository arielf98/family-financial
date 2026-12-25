import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { jakartaDate, type Page } from "@msf/shared";
import { bounds, type Goal, type GoalEntry } from "@msf/shared/planning";
import { Button } from "../ui";
import { request } from "../api";
import { names, issue } from "../ledger/model";
import { currency, field, Meter, type Editable, type Panel } from "./common";

export function Progress({
  ctx,
  r,
  g,
}: { g: Goal } & Pick<Panel, "ctx" | "r">) {
  const { money, t } = ctx;
  const complete = BigInt(g.allocated) >= BigInt(g.target);
  const today = jakartaDate(new Date()),
    asOf = today.startsWith(r.month) ? today : bounds(r.month).to;
  const state = g.paused
    ? t("Dijeda", "Paused")
    : complete
      ? t("Tercapai", "Reached")
      : g.due < asOf
        ? t("Lewat tenggat", "Overdue")
        : t("Aktif", "Active");
  return (
    <div className="stack">
      <div className="bar">
        <h2>{g.name}</h2>
        <b>{state}</b>
      </div>
      <small>
        {g.description} · {g.walletName ?? t("Tanpa dompet", "No wallet")} ·{" "}
        {t("Tenggat", "Due")} {g.due}
      </small>
      <Meter ctx={ctx} title={g.name} used={g.allocated} cap={g.target} goal />
      <small>
        {t("Alokasi bersih bulan ini", "Net allocation this month")} ·{" "}
        {money(BigInt(g.period))} / {money(BigInt(g.monthly))}
      </small>
    </div>
  );
}
function Entries({ ctx, g }: { ctx: Panel["ctx"]; g: Goal }) {
  const { base, money, t } = ctx;
  const q = useInfiniteQuery({
    queryKey: ["ledger", "entries", base, g.id],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      request<{ items: GoalEntry[]; next: string | null }>(
        base +
          "/goals/" +
          g.id +
          "/entries" +
          (pageParam ? "?before=" + pageParam : ""),
      ),
    getNextPageParam: (last) => last.next,
    retry: false,
  });
  return (
    <div className="stack">
      {q.error ? (
        <span role="alert">{issue(q.error, t)}</span>
      ) : !q.data ? (
        <small>{t("Memuat…", "Loading…")}</small>
      ) : !q.data.pages[0]?.items.length ? (
        <small>{t("Belum ada alokasi.", "No allocations yet.")}</small>
      ) : (
        q.data.pages
          .flatMap((page) => page.items)
          .map((e) => (
            <div key={e.id} className="plan-row">
              <div className="bar">
                {e.day}
                <b>{money(BigInt(e.delta))}</b>
              </div>
              <small>
                {names(ctx).person(e.actor)} {e.transfer && "· Transfer"}{" "}
                {e.note}
              </small>
            </div>
          ))
      )}
      {q.hasNextPage && (
        <Button
          variant="ghost"
          disabled={q.isFetching}
          onClick={() => q.fetchNextPage()}
        >
          {t("Lainnya", "More")}
        </Button>
      )}
    </div>
  );
}
function Allocation({ g, p }: { g: Goal; p: Editable }) {
  const { ctx, r, today, save } = p,
    { t, base, money } = ctx;
  const { from, to } = bounds(r.month),
    end = to < today ? to : today;
  const [mode, setMode] = useState(g.paused ? "release" : "add"),
    [id, setId] = useState("");
  const linking = mode === "link";
  const q = useInfiniteQuery({
    queryKey: ["ledger", "transfers", base, from, g.wallet],
    enabled: linking,
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      request<Page>(base + "/transactions/search", "POST", {
        from,
        to,
        kind: "transfer",
        wallet: g.wallet,
        limit: 100,
        cursor: pageParam || undefined,
      }),
    getNextPageParam: (last) => last.next,
    retry: false,
  });
  const transfers =
    q.data?.pages
      .flatMap((page) => page.items)
      .filter(
        (row) =>
          row.destination === g.wallet &&
          (ctx.session.role === "owner" || row.creator === ctx.session.id),
      ) ?? [];
  const selected = linking ? transfers.find((row) => row.id === id) : undefined;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save({
          action: "allocate",
          goal: g.id,
          amount: selected?.amount ?? field(data, "amount"),
          day: selected?.day ?? field(data, "day"),
          release: mode === "release",
          transfer: selected?.id ?? null,
          note: field(data, "note"),
        });
      }}
    >
      <label>
        {t("Jenis alokasi", "Allocation type")}
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          {!g.paused && (
            <option value="add">{t("Sisihkan dana", "Set aside")}</option>
          )}
          {!g.paused && g.wallet && (
            <option value="link">
              {t("Tautkan transfer masuk", "Link incoming transfer")}
            </option>
          )}
          <option value="release">{t("Lepaskan dana", "Release")}</option>
        </select>
      </label>
      {linking ? (
        <>
          <label>
            {t("Transfer masuk", "Incoming transfer")}
            <select value={id} required onChange={(e) => setId(e.target.value)}>
              <option value="">
                {t("Pilih transfer…", "Select transfer…")}
              </option>
              {transfers.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.day} · {money(BigInt(row.amount))} ·{" "}
                  {names(ctx).wallet(row.wallet)} ·{" "}
                  {row.description || row.id.slice(0, 6)}
                </option>
              ))}
            </select>
          </label>
          {q.hasNextPage && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => q.fetchNextPage()}
            >
              {t("Muat lagi", "Load more")}
            </Button>
          )}
          {q.error && <span role="alert">{issue(q.error, t)}</span>}
          <small>
            {t(
              "Transfer hanya dapat ditautkan sekali. Setelah ditautkan, transfer tidak bisa diubah atau dibatalkan.",
              "A transfer can be linked once. Linking prevents future edits and voids.",
            )}
          </small>
        </>
      ) : (
        <div className="pair">
          <label>
            {t("Tanggal", "Date")}
            <input
              type="date"
              required
              name="day"
              defaultValue={end}
              min={from}
              max={end}
            />
          </label>
          <label>
            {t("Nominal (Rp)", "Amount (Rp)")}
            <input required name="amount" {...currency} />
          </label>
        </div>
      )}
      <label>
        {t("Catatan alokasi", "Allocation note")}
        <input name="note" maxLength={160} />
      </label>
      <Button>{t("Simpan alokasi", "Save allocation")}</Button>
    </form>
  );
}
function GoalCard({ g, p }: { g: Goal; p: Editable }) {
  const { ctx, r, write, owner, save, today } = p,
    { t } = ctx;
  const [history, setHistory] = useState(false);
  return (
    <section className="panel stack">
      <Progress g={g} ctx={ctx} r={r} />
      {owner && today.startsWith(r.month) && (
        <Button
          variant="outline"
          onClick={() =>
            save({ action: "pause", goal: g.id, paused: !g.paused })
          }
        >
          {g.paused
            ? t("Aktifkan lagi", "Resume")
            : t("Jeda target", "Pause goal")}
        </Button>
      )}
      {write && (
        <details>
          <summary>{t("Catat alokasi", "Record allocation")}</summary>
          <Allocation g={g} p={p} />
        </details>
      )}
      {!r.closed && (
        <details onToggle={(e) => setHistory(e.currentTarget.open)}>
          <summary>{t("Riwayat semua bulan", "All-time history")}</summary>
          {history && <Entries g={g} ctx={ctx} />}
        </details>
      )}
    </section>
  );
}
export default function Goals(p: Editable) {
  const { r, ctx, save, owner, today } = p,
    { t } = ctx;
  return (
    <div className="stack">
      <small>
        {t(
          "Alokasi menandai dana untuk target. Saldo dompet dan pengeluaran tidak berubah. Catat perpindahan uang sebagai transfer.",
          "Allocations earmark funds and leave wallet balances and spending unchanged. Record money movements as transfers.",
        )}
      </small>
      <div className="goal-list">
        {r.goals.map((g) => (
          <GoalCard key={g.id} g={g} p={p} />
        ))}
        {!r.goals.length && (
          <p>{t("Belum ada target tabungan.", "No savings goals yet.")}</p>
        )}
        {owner && r.month <= today.slice(0, 7) && (
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              save({
                action: "goal",
                name: field(data, "name"),
                description: field(data, "description"),
                target: field(data, "target"),
                monthly: field(data, "monthly"),
                due: field(data, "due"),
                wallet: field(data, "wallet") || null,
              });
            }}
          >
            <h2>{t("Target baru", "New goal")}</h2>
            <label>
              {t("Nama target", "Goal name")}
              <input required name="name" maxLength={48} />
            </label>
            <label>
              {t("Deskripsi", "Description")}
              <input name="description" maxLength={240} />
            </label>
            <div className="pair">
              <label>
                {t("Target total (Rp)", "Total target (Rp)")}
                <input {...currency} required name="target" />
              </label>
              <label>
                {t("Target bulanan (Rp)", "Monthly target (Rp)")}
                <input {...currency} required name="monthly" defaultValue="0" />
              </label>
            </div>
            <label>
              {t("Tanggal target", "Target date")}
              <input
                name="due"
                type="date"
                min={bounds(r.month).from}
                required
              />
            </label>
            <label>
              {t("Dompet terkait", "Linked wallet")}
              <select name="wallet">
                <option value="">{t("Tanpa dompet", "No wallet")}</option>
                {ctx.family.wallets
                  .filter((w) => !w.archived)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </label>
            <Button>{t("Buat target", "Create goal")}</Button>
          </form>
        )}
      </div>
    </div>
  );
}
