import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { jakartaDate, monthStart } from "@msf/shared";
import { month } from "@msf/shared/planning";
import { issue, names } from "../ledger/model";
import { request } from "../api";
import { Button } from "../ui";
import { field, useMonth, type Editable, type Panel } from "./common";
import Budgets from "./Budgets";
import Goals from "./Goals";
import Review from "./Review";
import "./style.css";
type Props = Omit<Panel, "r">;
export default function Planning({ ctx, show }: Props) {
  const [params, set] = useSearchParams(),
    { t } = ctx,
    today = jakartaDate(new Date());
  const m = month.safeParse(params.get("month")).data ?? today.slice(0, 7);
  const tab =
    params.get("tab") === "review"
      ? "review"
      : params.get("tab") === "goals"
        ? "goals"
        : "budget";
  const version = Number(params.get("version")) || undefined;
  function select(value: string) {
    if (month.safeParse(value).success) set({ month: value, tab });
  }
  return (
    <div className="planning stack">
      <div className="month-switch">
        <Button
          variant="ghost"
          aria-label={t("Bulan sebelumnya", "Previous month")}
          onClick={() => select(monthStart(m + "-01", -1).slice(0, 7))}
        >
          <ChevronLeft size={18} />
        </Button>
        <input
          type="month"
          aria-label={t("Bulan", "Month")}
          min="1900-01"
          max="9999-11"
          value={m}
          onChange={(e) => select(e.target.value)}
        />
        <Button
          variant="ghost"
          aria-label={t("Bulan berikutnya", "Next month")}
          onClick={() => select(monthStart(m + "-01", 1).slice(0, 7))}
        >
          <ChevronRight size={18} />
        </Button>
      </div>
      <div className="plan-tabs">
        {Object.entries({
          budget: t("Anggaran", "Budget"),
          goals: t("Tabungan", "Savings"),
          review: t("Tinjauan", "Review"),
        }).map(([key, title]) => (
          <Link
            key={key}
            to={"?month=" + m + "&tab=" + key}
            aria-current={!version && key === tab ? "page" : undefined}
          >
            {title}
          </Link>
        ))}
      </div>
      {ctx.masked ? (
        <p>
          {t(
            "Tampilkan saldo untuk melihat rencana.",
            "Reveal balances to view planning.",
          )}
        </p>
      ) : (
        <Month
          key={m + tab + version}
          {...{ ctx, show, today, m, tab, version }}
        />
      )}
    </div>
  );
}
function Month({
  ctx,
  show,
  today,
  m,
  tab,
  version,
}: Props & {
  today: string;
  m: string;
  tab: string;
  version: number | undefined;
}) {
  const { t, base, session } = ctx;
  const q = useMonth(base, m, version),
    r = q.data;
  const client = useQueryClient();
  const history = useQuery({
    queryKey: ["ledger", "history", base, m],
    queryFn: () =>
      request<{ revision: number; actor: string; created: number }[]>(
        base + "/planning/history?month=" + m,
      ),
    enabled: tab === "review" && !version,
    retry: false,
  });
  const [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const attempt = useRef({ payload: "", key: "", pending: false });
  const warning = useRef<HTMLDivElement>(null);
  if (q.error)
    return (
      <div role="alert">
        {issue(q.error, t)}{" "}
        <Button onClick={() => q.refetch()}>{t("Coba lagi", "Retry")}</Button>
      </div>
    );
  if (!r || (q.isFetching && !q.isFetchedAfterMount))
    return <p>{t("Memuat…", "Loading…")}</p>;
  const write =
    !r.lockedBy &&
    !r.closed &&
    session.role !== "viewer" &&
    m <= today.slice(0, 7);
  const owner = !r.lockedBy && !r.closed && session.role === "owner";
  const save: Editable["save"] = async (fields) => {
    if (attempt.current.pending || version) return;
    const data = { ...fields, revision: r.revision, month: m },
      payload = JSON.stringify(data);
    if (payload !== attempt.current.payload)
      attempt.current = { payload, key: crypto.randomUUID(), pending: false };
    attempt.current.pending = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request(base + "/planning", "POST", data, attempt.current.key);
      await client.invalidateQueries({ queryKey: ["ledger"] });
      setMessage(t("Tersimpan", "Saved"));
    } catch (e) {
      const messages: Record<string, string> = {
        INVALID_BUDGET: t(
          "Periksa batas anak dan kategori yang diarsipkan.",
          "Check child limits and archived categories.",
        ),
        NO_BUDGET: t(
          "Bulan lalu belum memiliki anggaran.",
          "No budget for last month.",
        ),
        INVALID_TRANSFER: t(
          "Transfer tidak cocok atau sudah ditautkan.",
          "Transfer does not match or is already linked.",
        ),
        INSUFFICIENT_GOAL: t(
          "Dana tidak mencukupi pada tanggal ini atau setelahnya.",
          "Insufficient allocated funds on or after this date.",
        ),
        GOAL_LIMIT: t(
          "Periksa tenggat dan batas 50 target.",
          "Check the due date and the 50-goal limit.",
        ),
        PENDING_REVIEW: t(
          "Masih ada transaksi atau impor tertunda.",
          "Some transactions or imports still need review.",
        ),
        STALE: t(
          "Data berubah. Muat ulang lalu periksa kembali sebelum menyimpan.",
          "Data changed. Refresh and review before saving.",
        ),
      };
      setError((e instanceof Error && messages[e.message]) || issue(e, t));
      requestAnimationFrame(() => warning.current?.focus());
    } finally {
      attempt.current.pending = false;
      setBusy(false);
    }
  };
  const p = { r, ctx, show, save, owner, write, today };
  const url = "?tab=review&month=" + m;
  return (
    <>
      {error && (
        <div role="alert" ref={warning} tabIndex={-1}>
          {error}{" "}
          <Button
            onClick={() => {
              setError("");
              void client.invalidateQueries({ queryKey: ["ledger"] });
            }}
          >
            {t("Muat ulang", "Refresh")}
          </Button>
        </div>
      )}
      {message && <small role="status">{message}</small>}
      {r.closed && (
        <div className="panel">
          {t("Ditutup oleh", "Closed by")} {names(ctx).person(r.closedBy!)} ·{" "}
          {new Date(r.closedAt! * 1000).toLocaleString(t("id-ID", "en-GB"), {
            timeZone: "Asia/Jakarta",
          })}{" "}
          WIB · v{r.version}
        </div>
      )}
      {version ? (
        <Link className="plan-link" to={url}>
          {t("Kembali ke tinjauan terbaru", "Return to latest review")} ›
        </Link>
      ) : r.lockedBy && r.lockedBy !== m ? (
        <Link className="plan-link" to={"?tab=review&month=" + r.lockedBy}>
          {t("Terkunci hingga", "Locked through")} {r.lockedBy} ›
        </Link>
      ) : null}
      <fieldset key={r.revision} className="stack" disabled={busy}>
        {tab === "budget" ? (
          <Budgets {...p} />
        ) : tab === "goals" ? (
          <Goals {...p} />
        ) : (
          <Review {...p} />
        )}
        {tab === "review" &&
          session.role === "owner" &&
          !version &&
          r.closed &&
          m === r.lockedBy && (
            <form
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                save({
                  action: "reopen",
                  reason: field(new FormData(e.currentTarget), "reason"),
                  confirm: true,
                });
              }}
            >
              <label>
                {t("Alasan membuka kembali", "Reason for reopening")}
                <textarea name="reason" required maxLength={500} />
              </label>
              <label className="check">
                <input required type="checkbox" />
                {t(
                  "Izinkan perubahan kembali. Wajib masuk dalam 5 menit terakhir.",
                  "Allow edits again. Sign-in within the last 5 minutes is required.",
                )}
              </label>
              <Button variant="danger">
                {t("Buka kembali", "Reopen month")}
              </Button>
            </form>
          )}
      </fieldset>
      {tab === "review" && !version && history.error && (
        <p role="alert">{issue(history.error, t)}</p>
      )}
      {tab === "review" && !version && !!history.data?.length && (
        <section className="panel stack">
          <h2>{t("Riwayat penutupan", "Closing history")}</h2>
          {history.data.map((v) => (
            <Link
              className="plan-link"
              key={v.revision}
              to={url + "&version=" + v.revision}
            >
              v{v.revision} · {names(ctx).person(v.actor)} ·{" "}
              {new Date(v.created * 1000).toLocaleString(t("id-ID", "en-GB"), {
                timeZone: "Asia/Jakarta",
              })}{" "}
              WIB ›
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
