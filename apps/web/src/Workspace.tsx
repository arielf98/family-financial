import { useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, NavLink, useLocation } from "react-router";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { Editor, errorText, label, roleName, type Action } from "./Editor";
import {
  Wallet as WalletIcon,
  Landmark,
  Banknote,
  ShoppingCart,
  House,
  Heart,
  Car,
  Gift,
  Tags,
  Users,
  LogOut,
  Menu,
  Plus,
  Pencil,
  Archive,
  Merge,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import {
  total,
  type Session,
  type Family,
  type Category,
  type Wallet,
} from "@msf/shared";
import { Brand, Button, type Translate } from "./ui";
import { request, passkey } from "./api";
type Props = {
  session: Session;
  t: Translate;
  controls: ReactNode;
  clear: () => void;
};
const symbols = {
  wallet: WalletIcon,
  bank: Landmark,
  cash: Banknote,
  cart: ShoppingCart,
  home: House,
  heart: Heart,
  car: Car,
  gift: Gift,
};
function Icon({ item }: { item: Category | Wallet }) {
  const Glyph = symbols[item.icon];
  return (
    <span className={"glyph " + item.color}>
      <Glyph size={20} />
    </span>
  );
}
function Home({ session, t, controls, clear }: Props) {
  const base = "/workspaces/" + session.workspace;
  const query = useQuery({
    queryKey: ["family", session.workspace],
    queryFn: () => request<Family>(base + "/foundation"),
    retry: false,
  });
  const [collapsed, setCollapsed] = useState(false),
    [action, setAction] = useState<Action>(),
    [masked, setMasked] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("expense");
  const family = query.data;
  const owner = session.role === "owner";
  const nav = [
    { to: "/", icon: WalletIcon, title: t("Dompet", "Wallets") },
    { to: "/categories", icon: Tags, title: t("Kategori", "Categories") },
    { to: "/family", icon: Users, title: t("Keluarga", "Family") },
  ];
  const path = useLocation().pathname;
  const section = nav.find((n) => n.to === path) ?? nav[0]!;
  const wallet = section.to === "/",
    cats = section.to === "/categories";
  const money = (value: bigint) =>
    masked
      ? "••••••"
      : new Intl.NumberFormat("id-ID", {
          style: "currency",
          currency: "IDR",
          maximumFractionDigits: 0,
        }).format(value);
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => setMessage(""), 3200);
      return () => clearTimeout(timer);
    }
  }, [message]);
  async function logout(all = false) {
    try {
      await request("/auth/logout", "POST", { all });
      clear();
    } catch (e) {
      setError(errorText(e, t));
    }
  }
  const active = family?.wallets.filter((w) => !w.archived) ?? [];
  const categories =
    family?.categories.filter((c) => !c.archived && c.kind === filter) ?? [];
  const actions = (row: Category | Wallet) =>
    owner ? (
      <div className="actions">
        <Button
          variant="ghost"
          aria-label={
            t("Ubah ", "Edit ") + ("opening" in row ? row.name : label(row, t))
          }
          onClick={() =>
            setAction(
              "opening" in row
                ? { kind: "wallet", item: row }
                : { kind: "category", item: row },
            )
          }
        >
          <Pencil size={17} />
        </Button>
        {"parent" in row &&
          categories.some(
            (c) => c.id !== row.id && c.parent === row.parent,
          ) && (
            <Button
              variant="ghost"
              aria-label={t("Gabung ", "Merge ") + label(row, t)}
              onClick={() => setAction({ kind: "merge", item: row })}
            >
              <Merge size={17} />
            </Button>
          )}
        <Button
          variant="ghost"
          aria-label={
            t("Arsipkan ", "Archive ") +
            ("opening" in row ? row.name : label(row, t))
          }
          onClick={() => setAction({ kind: "archive", item: row })}
        >
          <Archive size={17} />
        </Button>
      </div>
    ) : null;
  return (
    <div className={"shell " + (collapsed ? "compact" : "")}>
      <aside>
        <Brand />
        <Button
          variant="ghost"
          className="collapse"
          aria-label={t("Ubah navigasi", "Toggle navigation")}
          onClick={() => setCollapsed(!collapsed)}
        >
          <Menu size={20} />
        </Button>
        <nav>
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              aria-label={n.title}
              end
              onClick={() => {
                setError("");
                void query.refetch();
              }}
            >
              <n.icon size={20} />
              <span>{n.title}</span>
            </NavLink>
          ))}
        </nav>
        <div className="profile">
          <b>{session.name}</b>
          <small>{roleName(session.role, t)}</small>
        </div>
      </aside>
      <main className="content">
        <header className="bar">
          <strong>{session.family}</strong>
          {controls}
          <Button
            variant="ghost"
            aria-label={t("Keluar", "Sign out")}
            onClick={() => logout()}
          >
            <LogOut size={18} />
          </Button>
        </header>
        <div className="page">
          <div className="bar title">
            <h1>{section.title}</h1>
            {family && (owner || (cats && session.role === "member")) && (
              <Button
                onClick={() =>
                  setAction(
                    wallet
                      ? { kind: "wallet" }
                      : cats
                        ? { kind: "category" }
                        : { kind: "invite" },
                  )
                }
              >
                <Plus size={18} />
                {wallet
                  ? t("Tambah dompet", "Add wallet")
                  : cats
                    ? t("Tambah kategori", "Add category")
                    : t("Undang anggota", "Invite member")}
              </Button>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          {query.isPending ? (
            <div className="skeleton" aria-busy="true">
              {t("Memuat…", "Loading…")}
            </div>
          ) : query.isError ? (
            <p role="alert">
              {errorText(query.error, t)}{" "}
              <Button onClick={() => query.refetch()}>
                {t("Coba lagi", "Retry")}
              </Button>
            </p>
          ) : (
            family && (
              <>
                {wallet ? (
                  <>
                    <section className="balance">
                      <div className="bar">
                        {t("Total saldo saat ini", "Total current balance")}
                        <Button
                          className="hover:bg-emerald-800"
                          variant="ghost"
                          onClick={() => setMasked(!masked)}
                          aria-label={t(
                            "Tampilkan atau sembunyikan saldo",
                            "Toggle balance visibility",
                          )}
                        >
                          {masked ? <EyeOff size={20} /> : <Eye size={20} />}
                        </Button>
                      </div>
                      <strong>{money(total(active))}</strong>
                      <span>
                        {active.filter((w) => w.included).length}{" "}
                        {t("dompet dalam total", "wallets included")}
                      </span>
                    </section>
                    <div className="list">
                      {!active.length && (
                        <div className="empty">
                          <WalletIcon size={34} />
                          <h2>{t("Belum ada dompet", "No wallets yet")}</h2>
                          <p>
                            {t(
                              "Pemilik dapat menambahkan rekening bank, uang tunai, atau tabungan.",
                              "The owner can add a bank account, cash or savings.",
                            )}
                          </p>
                        </div>
                      )}
                      {active.map((w) => (
                        <div className="row" key={w.id}>
                          <Icon item={w} />
                          <div className="detail">
                            <b>{w.name}</b>
                            <small>
                              {family.members.find((m) => m.id === w.owner)
                                ?.name ?? t("Nonaktif", "Inactive")}{" "}
                              · {w.opened}
                              {!w.included &&
                                t(" · Dikecualikan", " · Excluded")}
                            </small>
                          </div>
                          <strong>{money(BigInt(w.balance))}</strong>
                          {actions(w)}
                        </div>
                      ))}
                    </div>
                  </>
                ) : cats ? (
                  <>
                    <div className="tabs">
                      {["expense", "income"].map((v, i) => (
                        <Button
                          key={v}
                          variant={v === filter ? "primary" : "ghost"}
                          aria-pressed={v === filter}
                          onClick={() => setFilter(v)}
                        >
                          {i
                            ? t("Pemasukan", "Income")
                            : t("Pengeluaran", "Expenses")}
                        </Button>
                      ))}
                    </div>
                    <div className="list">
                      {!categories.length && (
                        <p className="empty">
                          {t("Belum ada kategori", "No categories yet")}
                        </p>
                      )}
                      {categories
                        .filter((r) => !r.parent)
                        .flatMap((root) => [
                          root,
                          ...categories.filter((r) => r.parent === root.id),
                        ])
                        .map((c) => (
                          <div
                            className={"row " + (c.parent ? "child" : "")}
                            key={c.id}
                          >
                            <Icon item={c} />
                            <div className="detail">{label(c, t)}</div>
                            {actions(c)}
                          </div>
                        ))}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="list">
                      {family.members.map((m) => (
                        <div key={m.id} className="row">
                          <span className="glyph emerald">
                            {m.name.slice(0, 1)}
                          </span>
                          <div className="detail">
                            <b>{m.name}</b>
                            <small>{roleName(m.role, t)}</small>
                          </div>
                          {owner && m.role !== "owner" && (
                            <Button
                              variant="danger"
                              onClick={() =>
                                setAction({ kind: "disable", item: m })
                              }
                            >
                              {t("Cabut akses", "Remove access")}
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="list stack security">
                      <h2>
                        <ShieldCheck size={20} />
                        {t("Keamanan akun", "Account security")}
                      </h2>
                      <p>
                        {t(
                          "Daftarkan perangkat cadangan agar tetap bisa mengakses akun.",
                          "Register a spare device to keep access to your account.",
                        )}
                      </p>
                      <Button
                        variant="outline"
                        onClick={async () => {
                          try {
                            await passkey("spare");
                            setMessage(t("Passkey tersimpan", "Passkey saved"));
                          } catch (e) {
                            setError(errorText(e, t));
                          }
                        }}
                      >
                        <KeyRound size={18} />
                        {t("Tambah passkey", "Add passkey")}
                      </Button>
                      <Button variant="outline" onClick={() => logout(true)}>
                        {t(
                          "Keluar dari semua perangkat",
                          "Sign out everywhere",
                        )}
                        <ArrowRight size={18} />
                      </Button>
                    </div>
                  </>
                )}
                {action && (
                  <Editor
                    action={action}
                    family={family}
                    t={t}
                    base={base}
                    close={() => {
                      setAction(undefined);
                      void query.refetch();
                    }}
                    done={async () => {
                      setAction(undefined);
                      setMessage(t("Perubahan tersimpan", "Changes saved"));
                      await query.refetch();
                    }}
                  />
                )}
              </>
            )
          )}
          {message && (
            <div className="toast" role="status">
              {message}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
export default function Workspace(props: Props) {
  const [client] = useState(() => new QueryClient());
  useEffect(() => () => client.clear(), [client]);
  return (
    <BrowserRouter>
      <QueryClientProvider client={client}>
        <Home {...props} />
      </QueryClientProvider>
    </BrowserRouter>
  );
}
