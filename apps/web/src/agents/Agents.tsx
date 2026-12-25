import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Context } from "../ledger/model";
import { issue } from "../ledger/model";
import { request } from "../api";
import { Button } from "../ui";
import Credentials from "./Credentials";
import Inbox from "./Inbox";
import "./style.css";

export type Props = {
  ctx: Context;
  save: (
    value: object,
  ) => Promise<{ secret?: string; replayed?: boolean } | undefined>;
  busy: boolean;
};
export default function Agents({ ctx }: { ctx: Context }) {
  const { base, t } = ctx,
    client = useQueryClient();
  const [keys, setKeys] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const retry = useRef({ body: "", key: "", pending: false }),
    warning = useRef<HTMLDivElement>(null);
  function change(value: boolean) {
    setMessage("");
    setError("");
    setKeys(value);
  }
  const save: Props["save"] = async (value) => {
    if (retry.current.pending) return;
    const path = keys ? "/credentials" : "/reviews",
      body = path + JSON.stringify(value);
    if (retry.current.body !== body)
      retry.current = { body, key: crypto.randomUUID(), pending: false };
    retry.current.pending = true;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const result = await request<{ secret?: string; replayed?: boolean }>(
        base + path,
        "POST",
        value,
        retry.current.key,
      );
      retry.current.body = "";
      await Promise.all([
        client.invalidateQueries({ queryKey: ["ledger"] }),
        client.invalidateQueries({ queryKey: ["family"] }),
      ]);
      setMessage(
        keys && result.replayed
          ? t(
              "Perubahan sudah tercatat. Ganti kunci jika rahasia tidak diterima.",
              "Already saved. Rotate the key if you missed the secret.",
            )
          : t("Perubahan tersimpan.", "Changes saved."),
      );
      return result;
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      const messages: Record<string, string> = {
        STALE: t(
          "Data berubah. Muat ulang dan periksa pilihan Anda.",
          "Data changed. Refresh and review your selection.",
        ),
        INACTIVE_AGENT: t(
          "Kunci agen tidak aktif. Tolak draf atau periksa kuncinya.",
          "Inactive agent key. Reject the draft or check the key.",
        ),
        POSSIBLE_DUPLICATE: t(
          "Periksa dan konfirmasi setiap kemungkinan duplikat.",
          "Review and confirm each possible duplicate.",
        ),
        KEY_LIMIT: t(
          "Cabut kunci lama sebelum membuat kunci baru.",
          "Revoke an old key before issuing another.",
        ),
      };
      setError(messages[code] ?? issue(e, t));
      requestAnimationFrame(() => warning.current?.focus());
    } finally {
      retry.current.pending = false;
      setBusy(false);
    }
  };
  if (ctx.masked)
    return (
      <p>
        {t(
          "Tampilkan saldo untuk meninjau draf atau mengelola kunci.",
          "Reveal balances to review drafts or manage keys.",
        )}
      </p>
    );
  const props = { ctx, save, busy };
  return (
    <div className="stack agents">
      {ctx.session.role === "owner" && (
        <div className="agent-tabs">
          <Button
            variant={!keys ? "primary" : "outline"}
            aria-pressed={!keys}
            disabled={busy}
            onClick={() => change(false)}
          >
            {t("Draf agen", "Agent drafts")}
          </Button>
          <Button
            variant={keys ? "primary" : "outline"}
            aria-pressed={keys}
            disabled={busy}
            onClick={() => change(true)}
          >
            {t("Kunci API", "API keys")}
          </Button>
        </div>
      )}
      {error && (
        <div ref={warning} tabIndex={-1} role="alert">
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
      {keys ? <Credentials {...props} /> : <Inbox {...props} />}
    </div>
  );
}
