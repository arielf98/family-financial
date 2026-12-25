import { useEffect, useState, useRef, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  jakartaDate,
  posting,
  type Posting,
  type History,
  type Transaction,
} from "@msf/shared";
import { X, Plus, ArrowRight } from "lucide-react";
import { Button } from "../ui";
import { request } from "../api";
import { label } from "../Editor";
import {
  issue,
  amount,
  kindName,
  names,
  type Context,
  type Entry,
  type Open,
} from "./model";

type Props = {
  ctx: Context;
  entry: Entry;
  open: Open;
  close: () => void;
  done: (again: boolean, wallet: string) => void;
  last: string;
};
const editable = (row: Transaction) =>
  row.status === "posted" && row.kind !== "fee" && row.kind !== "opening";
function Detail({
  ctx,
  row,
  open,
}: {
  ctx: Context;
  row: Transaction;
  open: Open;
}) {
  const { base, t, session } = ctx,
    n = names(ctx);
  const canEdit =
    session.role === "owner" ||
    (session.role === "member" && session.id === row.creator);
  const { data, isError } = useQuery({
    queryKey: ["ledger", "history", row.id],
    queryFn: () =>
      request<History>(base + "/transactions/" + row.id + "/history"),
    enabled: canEdit,
    retry: false,
  });
  const canWrite = session.role !== "viewer" && !ctx.masked;
  const current = data?.versions.find((r) => r.id === row.id) ?? row;
  const [error, setError] = useState("");
  async function related(id: string) {
    try {
      open({
        mode: "view",
        row: await request<Transaction>(base + "/transactions/" + id),
      });
    } catch (e) {
      setError(issue(e, t));
    }
  }
  const info = [
    [t("Tanggal", "Date"), row.day],
    [t("Dompet", "Wallet"), n.route(row)],
    [
      t("Kategori", "Category"),
      row.category ? n.category(row.category) : kindName(row.kind, t),
    ],
    [t("Biaya", "Fee"), row.fee !== "0" ? ctx.money(BigInt(row.fee)) : ""],
    [t("Anggota", "Member"), n.person(row.member)],
    [t("Dicatat oleh", "Created by"), n.person(row.creator)],
    [
      t("Sumber", "Source"),
      row.source === "agent"
        ? t("Agen", "Agent")
        : row.source === "csv"
          ? "CSV"
          : row.source === "manual"
            ? "Manual"
            : t("Sistem", "System"),
    ],
    [
      t("Klasifikasi", "Classification"),
      row.classification
        ? {
            needs: t("Kebutuhan", "Needs"),
            wants: t("Keinginan", "Wants"),
            goals: t("Tujuan", "Goals"),
          }[row.classification]
        : "",
    ],
    [t("Pedagang", "Merchant"), row.merchant],
    [t("Catatan", "Notes"), row.notes],
    [t("Tag", "Tags"), row.tags],
    [t("Referensi", "Reference"), row.reference],
  ];
  return (
    <div className="stack">
      <div>
        <small>
          {kindName(row.kind, t)} ·{" "}
          {current.status === "posted"
            ? t("Tercatat", "Posted")
            : t("Dibatalkan", "Voided")}
        </small>
        <h2>{n.title(row)}</h2>
        <strong className="big-value">{amount(row, ctx)}</strong>
      </div>
      <dl>
        {info.map(([k, v]) =>
          v ? (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {row.related && (
        <Button variant="outline" onClick={() => related(row.related!)}>
          {t("Lihat transaksi asal", "View original")} <ArrowRight size={16} />
        </Button>
      )}
      {canWrite && editable(current) && (
        <div className="entry-actions">
          {canEdit && (
            <Button onClick={() => open({ mode: "edit", row })}>
              {t("Ubah transaksi", "Edit transaction")}
            </Button>
          )}
          {row.kind !== "refund" && (
            <Button
              variant="outline"
              onClick={() => open({ mode: "duplicate", row })}
            >
              {t("Duplikat", "Duplicate")}
            </Button>
          )}
          {canEdit && row.kind === "expense" && (
            <Button
              variant="outline"
              onClick={() => open({ mode: "refund", row })}
            >
              {t("Catat refund", "Record refund")}
            </Button>
          )}
          {canEdit && (
            <Button
              variant="danger"
              onClick={() => open({ mode: "void", row })}
            >
              {t("Batalkan transaksi", "Void transaction")}
            </Button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {canEdit && (
        <>
          <h3>{t("Riwayat perubahan", "Audit history")}</h3>
          {isError ? (
            <p role="alert">
              {t("Riwayat tidak tersedia.", "History unavailable.")}
            </p>
          ) : !data ? (
            <small>{t("Memuat…", "Loading…")}</small>
          ) : (
            <>
              {data.versions.map((v) => (
                <Button
                  key={v.id}
                  variant="outline"
                  disabled={v.id === row.id}
                  onClick={() => open({ mode: "view", row: v })}
                >
                  {v.day} · {amount(v, ctx)} ·{" "}
                  {v.status === "posted"
                    ? t("Aktif", "Posted")
                    : t("Batal", "Voided")}
                </Button>
              ))}
              {data.events.map((e, i) => (
                <small key={i}>
                  {new Date(e.created * 1000).toLocaleString(
                    t("id-ID", "en-GB"),
                    { timeZone: "Asia/Jakarta" },
                  )}{" "}
                  WIB · {n.person(e.actor)} ·{" "}
                  {{
                    "import-confirm": t("Diimpor", "Imported"),
                    "import-reverse": t("Impor dibatalkan", "Import reversed"),
                    "transaction-post": t("Dicatat", "Posted"),
                    "transaction-replace": t("Dikoreksi", "Corrected"),
                    "transaction-void": t("Dibatalkan", "Voided"),
                    "create-wallet": t("Dompet dibuat", "Wallet created"),
                    "edit-wallet": t("Dompet diubah", "Wallet updated"),
                    "archive-wallet": t("Dompet diarsipkan", "Wallet archived"),
                  }[e.action] ?? e.action}
                </small>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
function Form({ ctx, entry, done, last, open }: Props) {
  const { t, family, session, base } = ctx,
    client = useQueryClient();
  const row = "row" in entry ? entry.row : undefined;
  const wallets = family.wallets.filter((w) => !w.archived);
  const [kind, setKind] = useState<Posting["kind"]>(
    entry.mode === "refund"
      ? "refund"
      : row && editable(row)
        ? (row.kind as Posting["kind"])
        : "expense",
  );
  const [wallet, setWallet] = useState(
    row?.wallet ??
      (wallets.some((w) => w.id === last) ? last : (wallets[0]?.id ?? "")),
  );
  const [cat, setCat] = useState(row?.category ?? "");
  const [value, setValue] = useState(
    entry.mode === "refund" ? "" : (row?.amount ?? ""),
  );
  const [fee, setFee] = useState(row?.fee === "0" ? "" : (row?.fee ?? ""));
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [warn, setWarn] = useState<string[]>([]);
  const [showCategory, setShowCategory] = useState(false),
    [newCategory, setNewCategory] = useState("");
  const [stale, setStale] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  const submitting = useRef(false);
  const transfer = kind === "transfer",
    refund = kind === "refund",
    voiding = entry.mode === "void",
    editing = entry.mode === "edit";
  const categories = family.categories.filter(
    (c) => !c.archived && c.kind === kind,
  );
  const today = jakartaDate(new Date());
  const [merchant, setMerchant] = useState(row?.merchant ?? "");
  const [description, setDescription] = useState(
    entry.mode === "refund" ? "" : (row?.description ?? ""),
  );
  const suggestions = useQuery({
    queryKey: ["ledger", "suggestions", base, kind],
    queryFn: () =>
      request<
        { category: string; uses: number; sample: string; merchant: string }[]
      >(base + "/transactions/suggestions?kind=" + kind),
    enabled: !transfer && !refund && !voiding,
    staleTime: 60000,
  });
  const ranked = suggestions.data ?? [];
  const suggested = ranked.find(
    (r) =>
      (merchant.trim().length >= 2 &&
        r.merchant.toLowerCase() === merchant.trim().toLowerCase()) ||
      (description.trim().length >= 3 &&
        r.sample.toLowerCase() === description.trim().toLowerCase()),
  );
  const categoryName = (id: string) => {
    const c = categories.find((c) => c.id === id);
    return c ? label(c, t) : "";
  };
  const options = wallets.map((w) => (
    <option key={w.id} value={w.id}>
      {w.name}
    </option>
  ));
  async function addCategory() {
    if (busy || !newCategory.trim()) return;
    setBusy(true);
    setError("");
    try {
      const created = await request<{ id: string }>(
        base + "/categories",
        "POST",
        {
          name: newCategory,
          kind,
          icon: "cart",
          color: "emerald",
          parent: null,
        },
      );
      await client.invalidateQueries({ queryKey: ["family"] });
      setCat(created.id);
      setNewCategory("");
      setShowCategory(false);
    } catch (e) {
      setError(issue(e, t));
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current || busy) return;
    if (stale) return;
    const fd = new FormData(e.currentTarget),
      get = (field: string) => String(fd.get(field) ?? "");
    const again =
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "again";
    const extra = {
      confirmOverdraft: fd.has("overdraft"),
      notes: get("notes"),
    };
    const original = editing && row?.kind === "refund" ? row.related : row?.id;
    const data = posting.safeParse({
      kind,
      wallet,
      day: get("day"),
      amount: value.replace(/^0+(?=\d)/, ""),
      category: transfer || refund ? null : cat,
      destination: transfer ? get("destination") : null,
      fee: transfer ? fee.replace(/^0+(?=\d)/, "") || "0" : "0",
      related: refund ? original : null,
      description,
      merchant: get("merchant"),
      reference: get("reference"),
      member: get("member") || session.id,
      tags: get("tags"),
      recurrence: kind === "income" ? get("recurrence") || null : null,
      classification: kind === "expense" ? get("classification") || null : null,
      confirmDuplicate: fd.has("duplicate"),
      ...extra,
    });
    if (!voiding && !data.success) {
      setError(issue(Error("INVALID_INPUT"), t));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const path =
        base +
        "/transactions" +
        (voiding ? "/" + row!.id + "/void" : editing ? "/" + row!.id : "");
      await request(
        path,
        editing ? "PATCH" : "POST",
        voiding
          ? { version: row!.version, ...extra }
          : editing
            ? { ...data.data, version: row!.version }
            : data.data,
        key,
      );
      done(again, wallet);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      if (code === "STALE") {
        setStale(true);
        await client.invalidateQueries({ queryKey: ["ledger"] });
      }
      if (["OVERDRAFT", "POSSIBLE_DUPLICATE"].includes(code))
        setWarn((prev) => [...new Set([...prev, code])]);
      setError(issue(e, t));
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }
  const notes = (
    <label>
      {t("Catatan", "Notes")}
      <textarea
        name="notes"
        maxLength={500}
        required={warn.includes("OVERDRAFT")}
        defaultValue={editing ? row?.notes : ""}
      />
    </label>
  );
  return (
    <form onSubmit={save} className="entry-form">
      {voiding ? (
        <>
          <p>
            {t(
              "Efek transaksi dan biaya terkait akan dibalik. Riwayat tetap tersimpan.",
              "Removes this posting and any linked fee. History is retained.",
            )}
          </p>
          <strong>
            {names(ctx).title(row!)} · {amount(row!, ctx)}
          </strong>
          {notes}
        </>
      ) : (
        <>
          {!editing && !refund && (
            <div className="type-tabs">
              {(["expense", "income", "transfer"] as const).map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    setCat("");
                    setShowCategory(false);
                    setWarn([]);
                    setError("");
                  }}
                >
                  {kindName(k, t)}
                </button>
              ))}
            </div>
          )}
          {refund && (
            <small>
              {t(
                "Dikembalikan ke kategori transaksi asal.",
                "Credited to the original expense category.",
              )}
            </small>
          )}
          <label className="nominal">
            {t("Jumlah (Rp)", "Amount (IDR)")}
            <input
              aria-label={t("Jumlah (Rp)", "Amount (IDR)")}
              autoFocus
              required
              inputMode="numeric"
              pattern="[0-9]{1,12}"
              value={value}
              placeholder="0"
              onChange={(e) => setValue(e.target.value)}
            />
            {!ctx.masked && /^[0-9]{1,12}$/.test(value) && (
              <small aria-hidden="true">{ctx.money(BigInt(value))}</small>
            )}
          </label>
          {!refund && !transfer && (
            <>
              <div className="category-picker">
                <label>
                  {t("Kategori", "Category")}
                  <select
                    required
                    value={cat}
                    onChange={(e) => setCat(e.target.value)}
                  >
                    <option value="">
                      {t("Pilih kategori", "Choose category")}
                    </option>
                    {categories
                      .filter((c) => !c.parent)
                      .flatMap((root) => [
                        root,
                        ...categories.filter((c) => c.parent === root.id),
                      ])
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.parent ? "↳ " : ""}
                          {label(c, t)}
                        </option>
                      ))}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={t("Kategori baru", "New category")}
                  onClick={() => setShowCategory(!showCategory)}
                >
                  <Plus size={18} />
                </Button>
              </div>
              {showCategory && (
                <div className="category-picker">
                  <label>
                    {t("Nama kategori", "Category name")}
                    <input
                      maxLength={48}
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                    />
                  </label>
                  <Button type="button" disabled={busy} onClick={addCategory}>
                    {t("Buat", "Create")}
                  </Button>
                </div>
              )}
              {ranked.length > 0 && (
                <div className="entry-actions">
                  {[
                    ...new Set([
                      suggested?.category,
                      ...ranked.map((r) => r.category),
                    ]),
                  ]
                    .filter(Boolean)
                    .slice(0, 3)
                    .map(
                      (id) =>
                        categoryName(id!) && (
                          <Button
                            key={id}
                            variant="outline"
                            type="button"
                            onClick={() => setCat(id!)}
                          >
                            {categoryName(id!)}
                          </Button>
                        ),
                    )}
                </div>
              )}
            </>
          )}
          <div className="pair">
            <label>
              {transfer
                ? t("Dari dompet", "From wallet")
                : t("Dompet", "Wallet")}
              <select
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                required
              >
                {options}
              </select>
            </label>
            {transfer ? (
              <label>
                {t("Ke dompet", "To wallet")}
                <select
                  required
                  name="destination"
                  key={wallet}
                  defaultValue={row?.destination ?? ""}
                >
                  <option value="">{t("Pilih", "Select")}</option>
                  {options.filter((o) => o.key !== wallet)}
                </select>
              </label>
            ) : null}
            {!transfer && (
              <label>
                {t("Tanggal", "Date")}
                <input
                  required
                  type="date"
                  name="day"
                  max={today}
                  defaultValue={editing ? row?.day : today}
                />
              </label>
            )}
          </div>
          {transfer && (
            <div className="pair">
              <label>
                {t("Biaya (Rp)", "Fee (IDR)")}
                <input
                  inputMode="numeric"
                  pattern="[0-9]{1,12}"
                  value={fee}
                  placeholder="0"
                  onChange={(e) => setFee(e.target.value)}
                />
                {/^[0-9]{1,12}$/.test(fee) && (
                  <small aria-hidden="true">{ctx.money(BigInt(fee))}</small>
                )}
              </label>
              <label>
                {t("Tanggal", "Date")}
                <input
                  required
                  type="date"
                  name="day"
                  max={today}
                  defaultValue={editing ? row?.day : today}
                />
              </label>
            </div>
          )}
          <label>
            {t("Keterangan", "Description")}
            <input
              maxLength={120}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <details open={warn.includes("OVERDRAFT") || undefined}>
            <summary>{t("Detail lainnya", "More details")}</summary>
            <div className="stack">
              <label>
                {t("Anggota", "Member")}
                <select name="member" defaultValue={row?.member ?? session.id}>
                  {family.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              {kind === "income" && (
                <label>
                  {t("Frekuensi", "Frequency")}
                  <select
                    name="recurrence"
                    defaultValue={row?.recurrence ?? ""}
                  >
                    <option value="">—</option>
                    <option value="regular">{t("Rutin", "Recurring")}</option>
                    <option value="once">{t("Sekali", "One-time")}</option>
                  </select>
                </label>
              )}
              {kind === "expense" && (
                <label>
                  {t("Klasifikasi", "Classification")}
                  <select
                    name="classification"
                    defaultValue={row?.classification ?? ""}
                  >
                    <option value="">—</option>
                    <option value="needs">{t("Kebutuhan", "Needs")}</option>
                    <option value="wants">{t("Keinginan", "Wants")}</option>
                    <option value="goals">{t("Tujuan", "Goals")}</option>
                  </select>
                </label>
              )}
              <label>
                {t("Pedagang", "Merchant")}
                <input
                  name="merchant"
                  maxLength={80}
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                />
              </label>
              <label>
                {t("Tag", "Tags")}
                <input name="tags" maxLength={100} defaultValue={row?.tags} />
              </label>
              <label>
                {t("Referensi", "Reference")}
                <input
                  name="reference"
                  maxLength={64}
                  defaultValue={editing ? row?.reference : ""}
                />
              </label>
              {notes}
            </div>
          </details>
        </>
      )}
      {warn.includes("OVERDRAFT") && (
        <label className="check">
          <input type="checkbox" required name="overdraft" />
          {t(
            "Saya sudah memeriksa saldo negatif dan memberi catatan.",
            "I checked the overdraft and added a note.",
          )}
        </label>
      )}
      {warn.includes("POSSIBLE_DUPLICATE") && (
        <label className="check">
          <input type="checkbox" required name="duplicate" />
          {t("Ini transaksi yang berbeda.", "This is a separate transaction.")}
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {stale && row && (
        <Button type="button" onClick={() => open({ mode: "view", row })}>
          {t("Periksa versi terbaru", "Check latest version")}
        </Button>
      )}
      <div className="submit-entry">
        <Button
          variant={voiding ? "danger" : "primary"}
          disabled={busy || stale}
        >
          {busy
            ? t("Menyimpan…", "Saving…")
            : voiding
              ? t("Konfirmasi pembatalan", "Confirm void")
              : t("Simpan transaksi", "Save transaction")}
        </Button>
        {!voiding && !editing && !refund && (
          <Button type="submit" value="again" variant="outline" disabled={busy}>
            {t("Simpan & lanjut", "Save & add another")}
          </Button>
        )}
      </div>
    </form>
  );
}
export function EntryDialog(props: Props) {
  const { t } = props.ctx;
  const el = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = el.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const title = {
    view: t("Detail transaksi", "Transaction details"),
    new: t("Catat transaksi", "Record transaction"),
    refund: t("Catat refund", "Record refund"),
    duplicate: t("Salin transaksi", "Copy transaction"),
    edit: t("Ubah transaksi", "Edit transaction"),
    void: t("Batalkan transaksi", "Void transaction"),
  }[props.entry.mode];
  return (
    <dialog
      ref={el}
      className="entry"
      aria-labelledby="entry-title"
      onCancel={props.close}
    >
      <div className="bar">
        <h2 id="entry-title">{title}</h2>
        <Button
          variant="ghost"
          onClick={props.close}
          aria-label={t("Tutup", "Close")}
        >
          <X />
        </Button>
      </div>
      {props.entry.mode === "view" ? (
        <Detail ctx={props.ctx} open={props.open} row={props.entry.row} />
      ) : (
        <Form {...props} />
      )}
    </dialog>
  );
}
