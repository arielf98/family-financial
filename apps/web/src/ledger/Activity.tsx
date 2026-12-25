import { lazy, Suspense, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  filters,
  type Filters,
  type Transaction,
  type Page,
} from "@msf/shared";
import { Button } from "../ui";
import { request } from "../api";
import { label } from "../Editor";
import {
  names,
  amount,
  kindName,
  kinds,
  issue,
  period,
  type Context,
  type Open,
} from "./model";
import { RecordButton } from "./Overview";

const Export = lazy(() => import("../imports/Export"));
function Records({
  rows,
  ctx,
  open,
}: {
  rows: Transaction[];
  ctx: Context;
  open: Open;
}) {
  const { t } = ctx,
    n = names(ctx);
  const columns: ColumnDef<Transaction>[] = [
    { header: t("Tanggal", "Date"), accessorKey: "day" },
    {
      header: t("Transaksi", "Transaction"),
      cell: ({ row: { original: r } }) => (
        <button
          className="link-record"
          onClick={() => open({ mode: "view", row: r })}
        >
          {n.title(r)}
          <small>
            {kindName(r.kind, t)} ·{" "}
            {r.source === "agent"
              ? t("Agen", "Agent")
              : r.source === "csv"
                ? "CSV"
                : r.source === "manual"
                  ? "Manual"
                  : t("Sistem", "System")}{" "}
            ·{" "}
            {r.status === "posted"
              ? t("Tercatat", "Posted")
              : t("Dibatalkan", "Voided")}
          </small>
        </button>
      ),
    },
    {
      header: t("Kategori", "Category"),
      cell: ({ row: { original: r } }) =>
        r.category || r.kind === "fee" ? n.category(r.category) : "—",
    },
    { header: t("Dompet", "Wallet"), cell: ({ row }) => n.route(row.original) },
    {
      header: t("Anggota", "Member"),
      cell: ({ row }) => n.person(row.original.member),
    },
    {
      header: t("Jumlah", "Amount"),
      cell: ({ row }) => <b>{amount(row.original, ctx)}</b>,
    },
    {
      id: "action",
      header: () => null,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          onClick={() => open({ mode: "view", row: row.original })}
        >
          {t("Detail", "Details")}
        </Button>
      ),
    },
  ];
  const table = useReactTable({
    data: rows,
    columns,
    manualPagination: true,
    getRowId: (r) => r.id,
    getCoreRowModel: getCoreRowModel(),
  });
  return (
    <>
      <table className="records">
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((h) => (
                <th key={h.id}>
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr className={row.original.status} key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="compact-records">
        {rows.map((row, i) => (
          <div key={row.id}>
            {rows[i - 1]?.day !== row.day && <h3>{row.day}</h3>}
            <RecordButton {...{ row, open, ctx }} />
          </div>
        ))}
      </div>
    </>
  );
}
export function Activity({
  ctx,
  open,
  filter,
  setFilter,
}: {
  ctx: Context;
  open: Open;
  filter: Filters;
  setFilter: (f: Filters) => void;
}) {
  const { base, t, family } = ctx;
  const [trail, setTrail] = useState<string[]>([]),
    [invalid, setInvalid] = useState(false);
  const params = { ...filter, cursor: trail.at(-1) };
  const { data, isError, error, refetch } = useQuery({
    queryKey: ["ledger", "activity", base, params],
    queryFn: () => request<Page>(base + "/transactions/search", "POST", params),
    retry: false,
  });
  function change(f: Filters) {
    setTrail([]);
    setFilter(f);
    setInvalid(false);
  }
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = filters.safeParse(
      Object.fromEntries(
        [...new FormData(e.currentTarget)].filter(([, v]) => v !== ""),
      ),
    );
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    change({
      ...parsed.data,
      batch: filter.batch,
      dimension: filter.dimension,
      group: filter.group,
      metric: filter.metric,
    });
  }
  const fields = [
    [
      "wallet",
      t("Dompet", "Wallet"),
      family.wallets.map((w) => [w.id, w.name]),
    ],
    [
      "category",
      t("Kategori", "Category"),
      family.categories.map((c) => [c.id, label(c, t)]),
    ],
    [
      "member",
      t("Anggota", "Member"),
      family.members.map((m) => [m.id, m.name]),
    ],
    ["kind", t("Jenis", "Type"), kinds.map((k) => [k, kindName(k, t)])],
    [
      "source",
      t("Sumber", "Source"),
      [
        ["manual", "Manual"],
        ["csv", "CSV"],
        ["agent", t("Agen", "Agent")],
        ["system", t("Sistem", "System")],
      ],
    ],
  ] as const;
  return (
    <div className="stack activity">
      <form className="panel" key={JSON.stringify(filter)} onSubmit={apply}>
        {(filter.metric || filter.batch) && (
          <small>
            {filter.batch
              ? t("Transaksi dari impor terpilih", "Selected import records")
              : t("Hasil dari analitik", "Analytics drill-down")}{" "}
            ·{" "}
            {t(
              "Atur ulang untuk semua transaksi.",
              "Reset to see all records.",
            )}
          </small>
        )}
        <div className="filter-grid">
          <label>
            {t("Pencarian", "Search")}
            <input
              type="search"
              name="q"
              defaultValue={filter.q}
              maxLength={80}
              placeholder={t("Keterangan, tag…", "Description, tags…")}
            />
          </label>
          <label>
            {t("Dari", "From")}
            <input
              required
              type="date"
              name="from"
              defaultValue={filter.from}
            />
          </label>
          <label>
            {t("Sampai", "To")}
            <input required type="date" name="to" defaultValue={filter.to} />
          </label>
          <label>
            {t("Urutan", "Order")}
            <select name="order" defaultValue={filter.order}>
              <option value="desc">{t("Terbaru", "Newest")}</option>
              <option value="asc">{t("Terlama", "Oldest")}</option>
            </select>
          </label>
        </div>
        <details
          open={
            fields.some(([k]) => filter[k]) ||
            !!(
              filter.merchant ||
              filter.tag ||
              filter.max ||
              filter.min ||
              (filter.status && filter.status !== "posted")
            )
          }
        >
          <summary>{t("Filter lainnya", "More filters")}</summary>
          <div className="filter-grid">
            {fields.map(([field, title, values]) => (
              <label key={field}>
                {title}
                <select name={field} defaultValue={filter[field]}>
                  <option value="">{t("Semua", "All")}</option>
                  {values.map(([v, text]) => (
                    <option value={v} key={v}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Status
              <select name="status" defaultValue={filter.status}>
                <option value="posted">{t("Tercatat", "Posted")}</option>
                <option value="voided">{t("Dibatalkan", "Voided")}</option>
                <option value="all">{t("Semua", "All")}</option>
              </select>
            </label>
            <label>
              {t("Pedagang", "Merchant")}
              <input
                name="merchant"
                defaultValue={filter.merchant}
                maxLength={80}
              />
            </label>
            <label>
              Tag
              <input name="tag" defaultValue={filter.tag} maxLength={48} />
            </label>
            <label>
              {t("Minimum (Rp)", "Minimum (IDR)")}
              <input
                type={ctx.masked ? "password" : "text"}
                autoComplete="off"
                name="min"
                inputMode="numeric"
                pattern="[0-9]{1,12}"
                defaultValue={filter.min}
              />
            </label>
            <label>
              {t("Maksimum (Rp)", "Maximum (IDR)")}
              <input
                type={ctx.masked ? "password" : "text"}
                autoComplete="off"
                name="max"
                inputMode="numeric"
                pattern="[0-9]{1,12}"
                defaultValue={filter.max}
              />
            </label>
          </div>
        </details>
        {invalid && (
          <p role="alert">
            {t(
              "Periksa nominal dan rentang 1–366 hari.",
              "Check amounts and the 1–366 day range.",
            )}
          </p>
        )}
        <div className="entry-actions">
          <Button>{t("Terapkan", "Apply")}</Button>
          {ctx.session.role === "owner" && !ctx.masked && (
            <Suspense fallback={null}>
              <Export ctx={ctx} filter={filter} />
            </Suspense>
          )}
          <Button
            type="reset"
            variant="outline"
            onClick={() => change(period("month"))}
          >
            {t("Atur ulang", "Reset")}
          </Button>
        </div>
      </form>
      {isError ? (
        <p role="alert">
          {issue(error, t)}{" "}
          <Button onClick={() => refetch()}>{t("Coba lagi", "Retry")}</Button>
        </p>
      ) : !data ? (
        <div className="skeleton">{t("Memuat…", "Loading…")}</div>
      ) : (
        <>
          <div className="panel">
            {data.items.length ? (
              <Records rows={data.items} ctx={ctx} open={open} />
            ) : (
              <p>
                {t(
                  "Tidak ada transaksi yang sesuai.",
                  "No matching transactions.",
                )}
              </p>
            )}
          </div>
          {(trail.length > 0 || data.next) && (
            <div className="bar">
              <Button
                variant="outline"
                disabled={!trail.length}
                onClick={() => setTrail(trail.slice(0, -1))}
              >
                {t("Kembali", "Previous")}
              </Button>
              {trail.length + 1}
              <Button
                variant="outline"
                disabled={!data.next}
                onClick={() => setTrail([...trail, data.next!])}
              >
                {t("Lanjut", "Next")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
