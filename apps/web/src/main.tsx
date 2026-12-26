import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Fingerprint,
  KeyRound,
  ArrowLeft,
  LockKeyhole,
  Globe,
  Sun,
  Moon,
  Monitor,
  ShieldCheck,
} from "lucide-react";
import type { Session } from "@msf/shared";
import { forget, passkey, request } from "./api";
import { Brand, Button, type Translate } from "./ui";
import "@fontsource-variable/inter/index.css";
import "./style.css";
function Login({ t, login }: { t: Translate; login: (s: Session) => void }) {
  const [invited, setInvited] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <main className="gate">
      <section className="intro">
        <Brand />
        <div>
          <div className="eyebrow">
            <LockKeyhole size={15} />
            {t("Ruang privat keluarga", "Private family space")}
          </div>
          <h1>
            {t("Keuangan keluarga,", "Family finances,")}
            <br />
            <em>{t("dikelola bersama.", "managed together.")}</em>
          </h1>
          <p>
            {t(
              "Atur dompet dan kategori bersama orang-orang yang Anda undang.",
              "Organize wallets and categories with the people you invite.",
            )}
          </p>
        </div>
        <div className="landscape" aria-hidden="true">
          <div className="sun" />
          <div className="hill" />
          <div className="house">
            <span />
            <i />
            <b />
          </div>
          <div className="tree" />
          <div className="tree little" />
        </div>
      </section>
      <section className="login">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const code = invited
              ? String(new FormData(e.currentTarget).get("code")).trim()
              : undefined;
            setBusy(true);
            setMessage("");
            try {
              login(await passkey(invited ? "register" : "login", code));
            } catch (error) {
              setMessage(
                error instanceof Error && error.message === "SLOW_DOWN"
                  ? t(
                      "Terlalu banyak percobaan. Coba lagi nanti.",
                      "Too many attempts. Try later.",
                    )
                  : t(
                      "Verifikasi gagal. Periksa passkey atau kode undangan, lalu coba lagi.",
                      "Verification failed. Check your passkey or invitation and retry.",
                    ),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="print">
            <Fingerprint size={36} />
          </div>
          <h2>
            {invited
              ? t("Gabung keluarga", "Join your family")
              : t("Selamat datang", "Welcome back")}
          </h2>
          <p>
            {invited
              ? t(
                  "Masukkan kode pribadi dari pemilik keluarga.",
                  "Enter the private code from your family owner.",
                )
              : t(
                  "Gunakan sidik jari, wajah, atau PIN perangkat untuk masuk.",
                  "Sign in with your fingerprint, face or device PIN.",
                )}
          </p>
          {invited && (
            <label>
              {t("Kode undangan", "Invitation code")}
              <input
                autoFocus
                autoComplete="off"
                type="password"
                name="code"
                minLength={64}
                maxLength={64}
                required
              />
            </label>
          )}
          <Button className="w-full" disabled={busy}>
            <KeyRound size={19} />
            {busy
              ? t("Memverifikasi…", "Verifying…")
              : invited
                ? t("Daftarkan passkey", "Register passkey")
                : t("Masuk dengan passkey", "Sign in with passkey")}
          </Button>
          <Button
            className="w-full"
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setInvited(!invited);
              setMessage("");
            }}
          >
            {invited ? (
              <>
                <ArrowLeft size={16} />
                {t("Kembali", "Back")}
              </>
            ) : (
              t("Gunakan undangan", "Use invitation")
            )}
          </Button>
          {message && <p role="alert">{message}</p>}
          <small>
            <ShieldCheck size={16} />
            {t("Khusus anggota yang diundang", "Invited members only")}
          </small>
        </form>
      </section>
    </main>
  );
}
const Workspace = lazy(() => import("./Workspace"));
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [lang, setLang] = useState(
    localStorage.getItem("lang") === "en" ? "en" : "id",
  );
  const [theme, setTheme] = useState(localStorage.getItem("theme") ?? "system");
  const t: Translate = (id, en) => (lang === "id" ? id : en);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("lang", lang);
    localStorage.setItem("theme", theme);
  }, [lang, theme]);
  function clear() {
    forget();
    setSession(null);
    window.history.replaceState(null, "", "/");
  }
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(clear, session.expires * 1000 - Date.now());
    const resume = () => {
      if (!document.hidden) request("/auth/session").catch(clear);
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("signed-out", clear);
    window.addEventListener("pagehide", clear);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("signed-out", clear);
      window.removeEventListener("pagehide", clear);
    };
  }, [session]);
  const controls = (
    <div className="controls">
      <Button
        variant="ghost"
        aria-label={t("English", "Bahasa Indonesia")}
        onClick={() => setLang(lang === "id" ? "en" : "id")}
      >
        <Globe size={16} />
        {lang.toUpperCase()}
      </Button>
      <Button
        variant="ghost"
        aria-label={t("Ganti tema", "Change theme") + " · " + theme}
        onClick={() =>
          setTheme(
            theme === "system" ? "dark" : theme === "dark" ? "light" : "system",
          )
        }
      >
        {theme === "dark" ? (
          <Moon size={18} />
        ) : theme === "light" ? (
          <Sun size={18} />
        ) : (
          <Monitor size={18} />
        )}
      </Button>
    </div>
  );
  return session ? (
    <Suspense fallback={<p aria-busy="true">{t("Memuat…", "Loading…")}</p>}>
      <Workspace session={session} t={t} controls={controls} clear={clear} />
    </Suspense>
  ) : (
    <>
      <div className="top">{controls}</div>
      <Login t={t} login={setSession} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
