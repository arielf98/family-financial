import { useEffect, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  chunkSize,
  canonicalChunk,
  shift,
  jakartaDate,
  type Batch,
  type CsvRow,
  type Review,
  type Filters,
} from "@msf/shared";
import { FileUp, ArrowRight } from "lucide-react";
import { Button, type Translate } from "../ui";
import { request } from "../api";
import { label } from "../Editor";
import { issue, names, type Context } from "../ledger/model";
import {
  columns,
  guess,
  validMap,
  template,
  normalize,
  validateDraft,
  download,
  fileLimit,
  type Mapping,
  type Grid,
  type Draft,
  type Column,
} from "./csv";

async function chunkDigest(rows: CsvRow[]) {
  const bytes = new TextEncoder().encode(canonicalChunk(rows));
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
}
const slots = ["1", "2", "3"];
function copy(t: Translate) {
  return {
    date: t("Tanggal", "Date"),
    description: t("Keterangan", "Description"),
    amount: t("Nominal", "Amount"),
    category: t("Kategori", "Category"),
    merchant: t("Pedagang", "Merchant"),
    reference: t("Referensi", "Reference"),
    credit: t("Kredit", "Credit"),
    debit: "Debit",
  };
}
function message(e: unknown, t: Translate) {
  const errors: Record<string, [string, string]> = {
    CURRENCY: [
      "Hanya rupiah (IDR) yang didukung.",
      "Only Indonesian rupiah (IDR) is supported.",
    ],
    LIMIT: ["Maksimum 2 MiB dan 300 baris.", "Maximum 2 MiB and 300 rows."],
    BAD_CSV: [
      "Periksa struktur CSV, pemisah dan pengodean berkas.",
      "Check CSV structure, delimiter and encoding.",
    ],
    STALE_PREVIEW: [
      "Data berubah. Buka ulang tinjauan dari riwayat.",
      "Data changed. Reopen the review from history.",
    ],
    IMPORT_STATE: [
      "Periksa status dan kelengkapan impor.",
      "Check import status and completeness.",
    ],
    REVERSAL_BLOCKED: [
      "Ada transaksi diubah, dibatalkan, atau terhubung ke refund. Seluruh pembatalan diblokir.",
      "Edited, voided or refunded records block the entire reversal.",
    ],
    REFERENCE_USED: [
      "Referensi sudah dipakai. Keluarkan baris tersebut.",
      "Reference in use. Exclude this row.",
    ],
    MAPPING: [
      "Pilih kolom yang berbeda untuk tiap bidang.",
      "Choose distinct columns for each field.",
    ],
  };
  const pair = e instanceof Error ? errors[e.message] : undefined;
  return pair ? t(...pair) : issue(e, t);
}
function Totals({ ctx, rows }: { ctx: Context; rows: CsvRow[] }) {
  const sum = (kind: string) =>
    rows.reduce((n, r) => (r.kind === kind ? n + BigInt(r.amount) : n), 0n);
  return (
    <div className="pair import-sums">
      <div>
        {ctx.t("Pemasukan", "Income")}
        <b>{ctx.money(sum("income"))}</b>
      </div>
      <div>
        {ctx.t("Pengeluaran", "Expenses")}
        <b>{ctx.money(sum("expense"))}</b>
      </div>
    </div>
  );
}
function DraftTable({
  ctx,
  rows,
  set,
}: {
  ctx: Context;
  rows: Draft[];
  set: (rows: Draft[]) => void;
}) {
  const { t, family } = ctx,
    [page, setPage] = useState(0),
    today = jakartaDate(new Date()),
    labels = copy(t);
  function update(line: number, patch: Partial<Draft>) {
    set(rows.map((d) => (d.line === line ? { ...d, ...patch } : d)));
  }
  return (
    <div className="stack">
      {rows.slice(page * 10, page * 10 + 10).map((d) => {
        const valid = validateDraft(d, today);
        const change = (patch: Partial<Draft>) => update(d.line, patch);
        return (
          <fieldset className="preview-line" key={d.line}>
            <legend>
              #{d.line} ·{" "}
              {d.skip
                ? t("Dilewati", "Excluded")
                : valid
                  ? t("Valid", "Valid")
                  : t("Perlu diperbaiki", "Needs repair")}
            </legend>
            <small>
              {t("Asli", "Original")} · {d.rawDate} · {d.rawAmount} ·{" "}
              {d.rawCategory || "—"}
            </small>
            <label className="check">
              <input
                type="checkbox"
                checked={d.skip}
                onChange={(e) => change({ skip: e.target.checked })}
              />
              {t("Lewati", "Exclude")} #{d.line}
            </label>
            {!d.skip && (
              <div className="filter-grid">
                <label>
                  {labels.date}
                  <input
                    type="date"
                    max={today}
                    value={d.day}
                    onChange={(e) => change({ day: e.target.value })}
                  />
                </label>
                <label>
                  {t("Jenis", "Type")}
                  <select
                    value={d.kind}
                    onChange={(e) =>
                      change({
                        kind: e.target.value as Draft["kind"],
                        category: "",
                      })
                    }
                  >
                    <option value="expense">
                      {t("Pengeluaran", "Expense")}
                    </option>
                    <option value="income">{t("Pemasukan", "Income")}</option>
                  </select>
                </label>
                <label>
                  {labels.amount}
                  <input
                    inputMode="numeric"
                    value={d.amount}
                    onChange={(e) => change({ amount: e.target.value })}
                  />
                </label>
                <label>
                  {labels.category}
                  <select
                    value={d.category}
                    onChange={(e) => change({ category: e.target.value })}
                  >
                    <option value="">
                      {t("Pilih kategori", "Choose category")}
                    </option>
                    {family.categories
                      .filter((c) => !c.archived && c.kind === d.kind)
                      .map((c) => (
                        <option value={c.id} key={c.id}>
                          {label(c, t)}
                        </option>
                      ))}
                  </select>
                </label>
                {(["description", "merchant", "reference"] as const).map(
                  (k) => (
                    <label key={k}>
                      {labels[k]}
                      <input
                        value={d[k]}
                        onChange={(e) => change({ [k]: e.target.value })}
                      />
                    </label>
                  ),
                )}
              </div>
            )}
          </fieldset>
        );
      })}
      {rows.length > 10 && (
        <div className="bar">
          <Button
            variant="outline"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            ←
          </Button>
          {page + 1} / {Math.ceil(rows.length / 10)}
          <Button
            variant="outline"
            disabled={page + 1 >= Math.ceil(rows.length / 10)}
            onClick={() => setPage(page + 1)}
          >
            →
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Imports({
  ctx,
  show,
}: {
  ctx: Context;
  show: (filter: Filters) => void;
}) {
  const { family, t, base, session } = ctx,
    n = names(ctx),
    client = useQueryClient();
  const wallets = family.wallets.filter((w) => !w.archived);
  const [wallet, setWallet] = useState(wallets[0]?.id ?? ""),
    [encoding, setEncoding] = useState("utf-8"),
    [delimiter, setDelimiter] = useState("");
  const [file, setFile] = useState<File>(),
    [grid, setGrid] = useState<Grid>(),
    [map, setMap] = useState<Mapping>(),
    [slot, setSlot] = useState("1");
  const [draft, setDraft] = useState<Draft[]>([]),
    [review, setReview] = useState<Review>(),
    [exclude, setExclude] = useState<number[]>([]);
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(0),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [ack, setAck] = useState(false),
    [negative, setNegative] = useState(false),
    [reason, setReason] = useState("");
  const actionKey = useRef(crypto.randomUUID()),
    worker = useRef<Worker | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      worker.current?.terminate();
      active.current = false;
    };
  }, []);
  const history = useQuery({
    queryKey: ["ledger", "imports", base],
    queryFn: () => request<Batch[]>(base + "/imports"),
    retry: false,
  });
  const today = jakartaDate(new Date()),
    rows = draft.filter((d) => !d.skip).map((d) => validateDraft(d, today)),
    clean = rows.filter((d): d is CsvRow => !!d);
  const invalid = rows.length - clean.length;
  useEffect(() => {
    if (review || error || notice) {
      document.querySelector(".csv")?.scrollIntoView({ block: "start" });
    }
  }, [review, error, notice]);
  const labels = copy(t);
  const posted = review?.batch.status === "posted";
  const selected = review?.rows.filter((r) => !exclude.includes(r.line)) ?? [];
  const warnings = selected.filter((r) => r.duplicate);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    setProgress(0);
    try {
      await fn();
    } catch (e) {
      setError(message(e, t));
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }
  function load(f: File) {
    setFile(f);
    setError("");
    setNotice("");
    setGrid(undefined);
    setMap(undefined);
    setDraft([]);
    if (!/\.csv$/i.test(f.name) || !f.size || f.size > fileLimit) {
      setError(message(Error(f.size > fileLimit ? "LIMIT" : "BAD_CSV"), t));
      return;
    }
    const workerInstance = new Worker(
      new URL("./reader.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.current = workerInstance;
    setBusy(true);
    function finish() {
      workerInstance.terminate();
      setBusy(false);
    }
    workerInstance.onerror = () => {
      finish();
      setError(message(Error("BAD_CSV"), t));
    };
    workerInstance.onmessage = ({
      data,
    }: {
      data: { grid?: Grid; error?: string };
    }) => {
      finish();
      if (data.grid) {
        setGrid(data.grid);
        setMap(guess(data.grid.head));
      } else setError(message(Error(data.error), t));
    };
    workerInstance.postMessage({ file: f, delimiter, encoding });
  }
  function mapping(save: boolean) {
    try {
      const key = "csv-layout-" + slot;
      if (save) localStorage.setItem(key, JSON.stringify(map));
      else
        setMap(template.parse(JSON.parse(localStorage.getItem(key) ?? "null")));
      setNotice(
        save
          ? t(
              "Pemetaan disimpan di perangkat ini.",
              "Mapping saved on this device.",
            )
          : t("Pemetaan diterapkan.", "Mapping loaded."),
      );
      setError("");
    } catch {
      setError(t("Slot belum tersedia.", "Slot unavailable."));
    }
  }
  function edit() {
    if (!map || !grid || !validMap(map, grid.head.length)) {
      setError(message(Error("MAPPING"), t));
      return;
    }
    setError("");
    setNotice("");
    setDraft(
      grid.data.map((r, i) => normalize(r, map, i + 1, family.categories)),
    );
  }
  async function inspect(id: string) {
    const result = await request<Review>(base + "/imports/" + id);
    if (result.batch.received !== result.batch.expected)
      throw Error("IMPORT_STATE");
    setReview(result);
    setExclude(result.rows.filter((r) => r.duplicate).map((r) => r.line));
    setAck(false);
    setNegative(false);
    setReason("");
    actionKey.current = crypto.randomUUID();
  }
  const attempt = useRef<{ identity: string; id: string } | null>(null);
  async function stage() {
    if (!file || !wallet || !clean.length || invalid) return;
    const chunks: CsvRow[][] = [];
    for (let i = 0; i < clean.length; i += chunkSize)
      chunks.push(clean.slice(i, i + chunkSize));
    const manifest = await Promise.all(chunks.map(chunkDigest));
    const filename = file.name.replace(/[/\\\p{C}]/gu, "_").slice(-128);
    const meta = {
      filename,
      wallet,
      manifest,
      expected: clean.length,
      total: draft.length,
    };
    const identity = JSON.stringify(meta);
    if (attempt.current?.identity !== identity)
      attempt.current = { identity, id: crypto.randomUUID() };
    const saved = await request<{ id: string }>(base + "/imports", "POST", {
      ...meta,
      id: attempt.current.id,
    });
    const id = saved.id;
    attempt.current = { id, identity };
    for (const [i, items] of chunks.entries()) {
      if (!active.current) return;
      await request(base + "/imports/" + id + "/chunks", "POST", {
        offset: i * chunkSize,
        rows: items,
      });
      setProgress((i + 1) / chunks.length);
    }
    await inspect(id);
    await history.refetch();
  }
  function reset() {
    setFile(undefined);
    setGrid(undefined);
    setDraft([]);
    setMap(undefined);
    setReview(undefined);
    attempt.current = null;
    setError("");
    setNotice("");
  }
  async function finish() {
    if (!review) return;
    const payload = {
      revision: review.revision,
      confirm: true,
      confirmOverdraft: negative,
      notes: reason,
      ...(posted ? {} : { exclude, acceptDuplicates: ack }),
    };
    await request(
      base + "/imports/" + review.batch.id + (posted ? "/reverse" : "/confirm"),
      "POST",
      payload,
      actionKey.current,
    );
    const count = posted ? review.batch.accepted : selected.length;
    reset();
    setNotice(
      (posted
        ? t("Impor dibatalkan", "Import reversed")
        : t("Impor berhasil", "Import completed")) +
        " · " +
        count +
        " " +
        t("transaksi", "transactions"),
    );
    await Promise.all([
      client.invalidateQueries({ queryKey: ["family"] }),
      client.invalidateQueries({ queryKey: ["ledger"] }),
    ]);
  }
  if (ctx.masked)
    return (
      <p className="panel">
        {t(
          "Tampilkan saldo untuk meninjau impor.",
          "Reveal balances to review imports.",
        )}
      </p>
    );
  return (
    <div className="stack csv">
      {notice && (
        <p className="panel" role="status">
          {notice}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy} className="panel stack">
        {review ? (
          <>
            <h2>
              {posted
                ? t("Batalkan seluruh impor", "Reverse entire import")
                : t("4. Konfirmasi impor", "4. Confirm import")}
            </h2>
            <b>
              {review.batch.filename} · {n.wallet(review.batch.wallet)}
            </b>
            {posted ? (
              <p>
                {t(
                  "Semua transaksi asli yang belum berubah akan dibatalkan sekaligus. Jika satu saja tidak memenuhi syarat, semuanya tetap utuh.",
                  "Void the entire original batch together. An ineligible record blocks the whole reversal.",
                )}
              </p>
            ) : (
              <>
                <p>
                  {review.batch.total} {t("baris", "rows")} · {selected.length}{" "}
                  {t("dipilih", "selected")} ·{" "}
                  {review.rows.filter((r) => r.duplicate).length}{" "}
                  {t("potensi duplikat", "possible duplicates")}
                </p>
                <Totals ctx={ctx} rows={selected} />
                <div className="scroll-review">
                  {review.rows.map((r) => (
                    <label key={r.line} className="review-item">
                      <input
                        type="checkbox"
                        disabled={!!r.blocked}
                        checked={!exclude.includes(r.line)}
                        onChange={(e) =>
                          setExclude(
                            e.target.checked
                              ? exclude.filter((x) => x !== r.line)
                              : [...exclude, r.line],
                          )
                        }
                      />
                      <span>
                        #{r.line} · {r.day} · {n.category(r.category)}
                        <small>
                          {r.description} {r.merchant} {r.reference}
                        </small>
                        {!!r.duplicate && (
                          <b>
                            {r.blocked
                              ? t("Referensi sudah ada", "Reference in use")
                              : t("Potensi duplikat", "Possible duplicate")}
                          </b>
                        )}
                      </span>
                      <b>
                        {r.kind === "expense" ? "−" : "+"}
                        {ctx.money(BigInt(r.amount))}
                      </b>
                    </label>
                  ))}
                </div>
                {warnings.length > 0 && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => setAck(e.target.checked)}
                    />
                    {t(
                      "Transaksi serupa ini memang berbeda.",
                      "These similar entries are separate transactions.",
                    )}
                  </label>
                )}
              </>
            )}
            <details>
              <summary>{t("Opsi saldo negatif", "Overdraft options")}</summary>
              <label className="check">
                <input
                  type="checkbox"
                  checked={negative}
                  onChange={(e) => setNegative(e.target.checked)}
                />
                {t(
                  "Izinkan saldo negatif dengan catatan",
                  "Allow an overdraft with a note",
                )}
              </label>
              <label>
                {t("Catatan", "Notes")}
                <input
                  value={reason}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            </details>
            <div className="entry-actions">
              <Button
                variant={posted ? "danger" : "primary"}
                disabled={
                  !posted && (!selected.length || (warnings.length > 0 && !ack))
                }
                onClick={() => run(finish)}
              >
                {posted
                  ? t("Konfirmasi pembatalan impor", "Confirm reversal")
                  : t("Impor baris terpilih", "Import selected rows")}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setReview(undefined);
                  setError("");
                }}
              >
                {t("Kembali", "Back")}
              </Button>
            </div>
          </>
        ) : draft.length ? (
          <>
            <h2>
              {t("3. Periksa baris", "3. Review rows")} · {n.wallet(wallet)}
            </h2>
            <p>
              {draft.length} {t("baris", "rows")} · {clean.length} valid ·{" "}
              {invalid} {t("perlu diperbaiki", "need repair")} ·{" "}
              {draft.length - rows.length} {t("dilewati", "excluded")}
            </p>
            <Totals ctx={ctx} rows={clean} />
            <p>
              {t(
                "Periksa tanda, tanggal, dan kategori. Lewati transfer internal dan refund, lalu catat terpisah. Saldo baru berubah setelah konfirmasi.",
                "Check signs, dates and categories. Exclude internal transfers and refunds and record them separately. Balances change only on confirmation.",
              )}
            </p>
            <DraftTable ctx={ctx} rows={draft} set={setDraft} />
            <Button
              disabled={!!invalid || !clean.length}
              onClick={() => run(stage)}
            >
              {t("Periksa duplikat", "Check duplicates")}
              <ArrowRight size={16} />
            </Button>
            <Button variant="outline" onClick={() => setDraft([])}>
              {t("Ubah pemetaan", "Remap columns")}
            </Button>
          </>
        ) : grid && map ? (
          <>
            <h2>{t("2. Petakan kolom", "2. Map columns")}</h2>
            <p>
              {file?.name} · {n.wallet(wallet)} · {grid.data.length}{" "}
              {t("baris", "rows")}
            </p>
            <div className="entry-actions">
              <select
                aria-label={t("Slot templat", "Template slot")}
                value={slot}
                onChange={(e) => setSlot(e.target.value)}
              >
                {slots.map((s) => (
                  <option key={s} value={s}>
                    {t("Templat", "Template")} {s}
                  </option>
                ))}
              </select>
              <Button variant="outline" onClick={() => mapping(true)}>
                {t("Simpan pemetaan", "Save mapping")}
              </Button>
              <Button variant="outline" onClick={() => mapping(false)}>
                {t("Gunakan templat", "Load mapping")}
              </Button>
            </div>
            <div className="pair">
              <label>
                {t("Format tanggal", "Date format")}
                <select
                  value={map.format}
                  onChange={(e) =>
                    setMap({
                      ...map,
                      format: e.target.value as Mapping["format"],
                    })
                  }
                >
                  <option value="ymd">YYYY-MM-DD</option>
                  <option value="dmy">DD/MM/YYYY</option>
                  <option value="mdy">MM/DD/YYYY</option>
                </select>
              </label>
              <label>
                {t("Format nominal", "Amount format")}
                <select
                  value={map.locale}
                  onChange={(e) =>
                    setMap({
                      ...map,
                      locale: e.target.value as Mapping["locale"],
                    })
                  }
                >
                  <option value="id">1.234,00</option>
                  <option value="en">1,234.00</option>
                </select>
              </label>
              <label>
                {t("Kolom nominal", "Amount columns")}
                <select
                  value={Number(map.split)}
                  onChange={(e) =>
                    setMap({ ...map, split: e.target.value === "1" })
                  }
                >
                  <option value="0">{t("Satu kolom", "Signed amount")}</option>
                  <option value="1">
                    {t("Debit dan kredit", "Debit and credit")}
                  </option>
                </select>
              </label>
              <label>
                {t("Pengeluaran", "Expense")}
                <select
                  value={Number(map.invert)}
                  onChange={(e) =>
                    setMap({ ...map, invert: e.target.value === "1" })
                  }
                >
                  <option value="0">
                    {map.split ? "Debit" : t("Negatif", "Negative")}
                  </option>
                  <option value="1">
                    {map.split
                      ? t("Kredit", "Credit")
                      : t("Positif", "Positive")}
                  </option>
                </select>
              </label>
              {columns
                .filter((k) =>
                  map.split ? k !== "amount" : k !== "debit" && k !== "credit",
                )
                .map((k: Column) => (
                  <label key={k}>
                    {labels[k]}
                    <select
                      value={map[k]}
                      onChange={(e) =>
                        setMap({ ...map, [k]: Number(e.target.value) })
                      }
                    >
                      <option value="-1">—</option>
                      {grid.head.map((h, i) => (
                        <option key={i} value={i}>
                          {i + 1}. {h} · {grid.data[0]?.[i]?.slice(0, 32)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
            </div>
            <Button onClick={edit}>{t("Tinjau baris", "Review rows")}</Button>
            <Button variant="outline" onClick={reset}>
              {t("Pilih berkas lain", "Choose another file")}
            </Button>
          </>
        ) : (
          <>
            <h2>
              {t("1. Pilih rekening dan berkas", "1. Choose a wallet and file")}
            </h2>
            <p>
              {t(
                "CSV rupiah (IDR) dengan judul kolom, maksimal 2 MiB dan 300 baris. Berkas asli tetap di perangkat ini.",
                "IDR CSV with headers, up to 2 MiB and 300 rows. The original file stays on this device.",
              )}
            </p>
            <label>
              {t("Dompet tujuan", "Destination wallet")}
              <select
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="pair">
              <label>
                {t("Pemisah", "Delimiter")}
                <select
                  value={delimiter}
                  onChange={(e) => setDelimiter(e.target.value)}
                >
                  <option value="">{t("Otomatis", "Auto")}</option>
                  {[",", ";", "|", "\t"].map((d) => (
                    <option key={d} value={d}>
                      {d === "\t" ? "Tab" : d}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Pengodean", "Encoding")}
                <select
                  value={encoding}
                  onChange={(e) => setEncoding(e.target.value)}
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="windows-1252">Windows-1252</option>
                  <option value="utf-16le">UTF-16 LE</option>
                </select>
              </label>
            </div>
            {wallet ? (
              <label
                className="drop"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (f && !busy) load(f);
                }}
              >
                <FileUp />
                {t("Tarik atau pilih CSV", "Drop or select CSV")}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) load(f);
                    e.target.value = "";
                  }}
                />
              </label>
            ) : (
              <p>
                {t("Buat dompet terlebih dahulu.", "Create a wallet first.")}
              </p>
            )}
            <Button
              variant="outline"
              onClick={() =>
                download(
                  "Date,Description,Amount,Category,Merchant,Reference\r\n" +
                    today +
                    ",Sample,-15000,Makanan,Demo,SAMPLE001\r\n",
                  "sample.csv",
                )
              }
            >
              {t("Unduh contoh CSV", "Download sample CSV")}
            </Button>
          </>
        )}
      </fieldset>
      {busy && (
        <progress
          max={1}
          value={progress || undefined}
          aria-label={t("Memproses", "Processing")}
        />
      )}
      <section className="panel">
        <h2>{t("Riwayat impor", "Import history")}</h2>
        {history.isError ? (
          <p role="alert">{issue(history.error, t)}</p>
        ) : history.isPending ? (
          <p>{t("Memuat…", "Loading…")}</p>
        ) : !history.data.length ? (
          <p>{t("Belum ada impor.", "No imports yet.")}</p>
        ) : (
          history.data.map((b) => (
            <div className="batch" key={b.id}>
              <b>
                {b.filename} · {n.wallet(b.wallet)}
              </b>
              <small>
                {new Date(b.created * 1000).toLocaleString(
                  t("id-ID", "en-GB"),
                  { timeZone: "Asia/Jakarta" },
                )}{" "}
                WIB · {n.person(b.actor)} · {b.id}
              </small>
              {b.firstDay && b.lastDay && (
                <small>
                  {b.firstDay} – {b.lastDay}
                </small>
              )}
              <p>
                {b.status === "staged"
                  ? t("Menunggu konfirmasi", "Staged") +
                    " " +
                    b.received +
                    "/" +
                    b.expected
                  : (b.status === "posted"
                      ? t("Diimpor", "Imported")
                      : t("Dibatalkan", "Reversed")) +
                    " · " +
                    b.accepted +
                    " " +
                    t("berhasil", "accepted") +
                    " · " +
                    (b.total - b.accepted) +
                    " " +
                    t("dilewati", "excluded") +
                    " · " +
                    b.duplicates +
                    " " +
                    t("duplikat", "duplicates")}
              </p>
              <div className="entry-actions">
                {b.status === "staged" && b.received === b.expected && (
                  <Button
                    disabled={busy}
                    variant="outline"
                    onClick={() => run(() => inspect(b.id))}
                  >
                    {t("Lanjutkan", "Resume")}
                  </Button>
                )}
                {b.status === "staged" && b.received < b.expected && (
                  <small>
                    {t(
                      "Pilih ulang berkas untuk mencoba lagi. Saldo belum berubah.",
                      "Reselect the file to retry. No balances changed.",
                    )}
                  </small>
                )}
                {b.firstDay &&
                  b.lastDay &&
                  b.firstDay < shift(b.lastDay, -365) && (
                    <small>
                      {t(
                        "Riwayat dibuka pada 366 hari terakhir. Ubah tanggal untuk melihat baris lebih lama.",
                        "History opens on the final 366 days. Adjust dates for older rows.",
                      )}
                    </small>
                  )}
                {b.status !== "staged" && (
                  <Button
                    variant="outline"
                    onClick={() => showBatch(b, show, today)}
                  >
                    {t("Lihat transaksi", "View transactions")}
                  </Button>
                )}
                {b.status === "posted" && session.role === "owner" && (
                  <Button
                    disabled={busy}
                    variant="danger"
                    onClick={() => run(() => inspect(b.id))}
                  >
                    {t("Batalkan impor", "Reverse import")}
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
function showBatch(b: Batch, show: (filter: Filters) => void, today: string) {
  const to = b.lastDay ?? today,
    earliest = shift(to, -365);
  show({
    batch: b.id,
    from: b.firstDay && b.firstDay > earliest ? b.firstDay : earliest,
    to,
    status: "all",
  });
}
