import { useState } from "react";
import type { Filters, Page, Transaction } from "@msf/shared";
import { names, issue, type Context } from "../ledger/model";
import { Button } from "../ui";
import { request } from "../api";
import { download, safeCsv } from "./csv";

export default function Export({
  ctx,
  filter,
}: {
  ctx: Context;
  filter: Filters;
}) {
  const { base, t } = ctx,
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      const n = names(ctx);
      const rows: Transaction[] = [];
      let revision: number | undefined, cursor: string | undefined;
      do {
        const res: Page & { revision: number } = await request(
          base + "/transactions/export",
          "POST",
          { ...filter, cursor },
          undefined,
          revision,
        );
        if (revision !== undefined && res.revision !== revision)
          throw Error("STALE");
        revision = res.revision;
        cursor = res.next ?? undefined;
        rows.push(...res.items);
        if (cursor && rows.length >= 1000) {
          setError(
            t(
              "Pilih rentang lebih pendek, maksimal 1.000 transaksi.",
              "Choose a shorter range, up to 1,000 records.",
            ),
          );
          return;
        }
      } while (cursor);
      if (!rows.length) {
        setError(t("Tidak ada transaksi.", "No transactions."));
        return;
      }
      const header = [
        "Date",
        "Kind",
        "Amount_IDR",
        "Wallet",
        "Destination",
        "Category",
        "Description",
        "Merchant",
        "Member",
        "Tags",
        "Notes",
        "Reference",
        "Source",
        "Status",
        "ID",
        "Related",
        "Replaces",
        "Classification",
        "Recurrence",
      ];
      const values = rows.map((r) => [
        r.day,
        r.kind,
        r.amount,
        n.wallet(r.wallet),
        r.destination ? n.wallet(r.destination) : "",
        r.category ? n.category(r.category) : "",
        r.description,
        r.merchant,
        n.person(r.member),
        r.tags,
        r.notes,
        r.reference,
        r.source,
        r.status,
        r.id,
        r.related ?? "",
        r.replaces ?? "",
        r.classification ?? "",
        r.recurrence ?? "",
      ]);
      download(
        safeCsv([header, ...values]),
        "transactions-" + filter.from + "-" + filter.to + ".csv",
      );
    } catch (e) {
      setError(issue(e, t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button type="button" variant="outline" disabled={busy} onClick={save}>
        {busy ? t("Menyiapkan…", "Preparing…") : t("Ekspor CSV", "Export CSV")}
      </Button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
