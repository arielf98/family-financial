import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { scopes, type Credential, type Scope } from "@msf/shared/agent";
import { issue } from "../ledger/model";
import { request } from "../api";
import { Button } from "../ui";
import type { Props } from "./Agents";

export default function Credentials({ ctx, busy, save }: Props) {
  const { base, t } = ctx;
  const q = useQuery({
    queryKey: ["ledger", "credentials", base],
    queryFn: () => request<Credential[]>(base + "/credentials"),
    retry: false,
  });
  const [visible, setVisible] = useState(false),
    [secret, setSecret] = useState(""),
    [copied, setCopied] = useState(false),
    [copyError, setCopyError] = useState(false);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        setSecret("");
        setVisible(false);
        setCopied(false);
        setCopyError(false);
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const labels: Record<Scope, string> = {
    "drafts:write": t("Buat draf", "Submit drafts"),
    "drafts:read": t("Status draf sendiri", "Own draft status"),
    "wallets:read": t("Nama dompet", "Wallet names"),
    "categories:read": t("Daftar kategori", "Category list"),
    "transactions:read": t(
      "Riwayat transaksi dan deskripsi",
      "Transactions and descriptions",
    ),
    "summary:read": t("Ringkasan arus kas", "Cash flow totals"),
    "spending:read": t("Pengeluaran per kategori", "Spending by category"),
    "budgets:read": t("Pemakaian anggaran", "Budget usage"),
    "reviews:read": t("Ringkasan bulanan", "Monthly totals"),
  };
  const date = (s: number) =>
    new Date(s * 1000).toLocaleString(t("id-ID", "en-GB"), {
      timeZone: "Asia/Jakarta",
    }) + " WIB";
  async function send(value: object) {
    const result = await save(value);
    if (result?.secret && !document.hidden) setSecret(result.secret);
  }
  if (secret)
    return (
      <div className="panel stack">
        <h2>{t("Simpan kunci sekarang", "Save your key now")}</h2>
        <small>
          {t(
            "Rahasia ini hanya muncul sekali. Simpan di pengelola kata sandi. Saat tab disembunyikan, kunci akan hilang dari layar.",
            "This secret appears once. Store it in a password manager. It is cleared when the tab is hidden.",
          )}
        </small>
        <label>
          {t("Kunci rahasia", "Secret key")}
          <input
            type={visible ? "text" : "password"}
            autoComplete="off"
            readOnly
            value={secret}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <Button
          variant="outline"
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible
            ? t("Sembunyikan kunci", "Hide key")
            : t("Tampilkan kunci", "Reveal key")}
        </Button>
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(secret);
              setCopied(true);
            } catch {
              setCopyError(true);
            }
          }}
        >
          {t("Salin kunci", "Copy key")}
        </Button>
        {copied && (
          <small role="status">
            {t(
              "Disalin. Bersihkan papan klip setelah disimpan.",
              "Copied. Clear the clipboard after saving.",
            )}
          </small>
        )}
        {copyError && (
          <small role="alert">
            {t(
              "Akses papan klip ditolak. Tampilkan kunci untuk menyalinnya secara manual.",
              "Clipboard access denied. Reveal the key to copy manually.",
            )}
          </small>
        )}
        <Button
          variant="outline"
          onClick={() => {
            setSecret("");
            setVisible(false);
            setCopied(false);
            setCopyError(false);
          }}
        >
          {t("Selesai dan sembunyikan", "Done and hide")}
        </Button>
      </div>
    );
  return (
    <div className="panels">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void send({
            action: "issue",
            name: data.get("name"),
            days: Number(data.get("days")),
            scopes: data.getAll("scope"),
          });
        }}
      >
        <h2>{t("Kunci baru", "New key")}</h2>
        <small>
          {t(
            "Hanya untuk agen tepercaya. Pilih izin seminimal mungkin. Masuk ulang jika sudah lebih dari 5 menit.",
            "Trusted agents only. Grant the minimum permissions. Sign in again after five minutes.",
          )}
        </small>
        <label>
          {t("Nama agen", "Agent name")}
          <input name="name" maxLength={48} required />
        </label>
        <label>
          {t("Masa berlaku (hari)", "Lifetime (days)")}
          <input
            name="days"
            type="number"
            required
            min={1}
            max={90}
            defaultValue={7}
          />
        </label>
        <fieldset>
          <legend>{t("Izin", "Permissions")}</legend>
          {scopes.map((scope) => (
            <label className="check" key={scope}>
              <input
                name="scope"
                type="checkbox"
                value={scope}
                defaultChecked={scope === "drafts:write"}
              />
              {labels[scope]}
            </label>
          ))}
        </fieldset>
        <Button disabled={busy}>
          <KeyRound size={16} />
          {t("Buat kunci", "Issue key")}
        </Button>
      </form>
      <section className="stack">
        <h2>{t("Akses agen", "Agent access")}</h2>
        {q.error ? (
          <div role="alert">
            {issue(q.error, t)}{" "}
            <Button onClick={() => q.refetch()}>
              {t("Coba lagi", "Retry")}
            </Button>
          </div>
        ) : !q.data ? (
          <small>{t("Memuat…", "Loading…")}</small>
        ) : !q.data.length ? (
          <small>{t("Belum ada kunci.", "No keys yet.")}</small>
        ) : (
          q.data.map((k) => (
            <div
              key={k.id + k.generation + k.revoked}
              className="agent-row stack"
            >
              <div className="bar">
                <b>
                  {k.name} · {k.id.slice(0, 8)}
                </b>
                <small>
                  {k.revoked
                    ? t("Dicabut", "Revoked")
                    : k.expires * 1000 <= Date.now()
                      ? t("Kedaluwarsa", "Expired")
                      : t("Aktif", "Active")}{" "}
                  · v{k.generation}
                </small>
              </div>
              <small>{k.scopes.map((s) => labels[s]).join(" · ")}</small>
              <small>
                {t("Berakhir", "Expires")} {date(k.expires)}
                <br />
                {t("Terakhir digunakan", "Last used")}{" "}
                {k.lastUsed ? date(k.lastUsed) : "—"}
              </small>
              {!k.revoked && (
                <details>
                  <summary>{t("Kelola kunci", "Manage key")}</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const d = new FormData(e.currentTarget);
                      const action = d.get("action");
                      void send({
                        action,
                        id: k.id,
                        generation: k.generation,
                        confirm: true,
                        ...(action === "rotate" ? { days: 7 } : {}),
                      });
                    }}
                  >
                    <label>
                      {t("Tindakan", "Action")}
                      <select name="action">
                        <option value="rotate">
                          {t("Ganti kunci · 7 hari", "Rotate key · 7 days")}
                        </option>
                        <option value="revoke">
                          {t("Cabut akses", "Revoke access")}
                        </option>
                      </select>
                    </label>
                    <label className="check">
                      <input type="checkbox" required />
                      {t(
                        "Nonaktifkan kunci lama segera",
                        "Disable old key immediately",
                      )}
                    </label>
                    <Button disabled={busy} variant="danger">
                      {t("Konfirmasi tindakan", "Confirm action")}
                    </Button>
                  </form>
                </details>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
