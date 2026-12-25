import { jakartaDate, prior, summary } from "@msf/shared";
import {
  bounds,
  envelopes,
  type Monthly,
  type BudgetGroup,
} from "@msf/shared/planning";
import { Problem, type Ctx } from "../core";

const net =
  "CASE WHEN t.kind IN ('expense','fee') THEN t.amount WHEN t.kind='refund' THEN -t.amount ELSE 0 END";
export const unresolved = `SELECT DISTINCT b.id,b.filename,b.actor FROM import_batches b JOIN import_rows r ON b.workspace=r.workspace AND b.id=r.batch WHERE b.workspace=? AND b.status='staged' AND r.day<=?`;
export async function report(
  c: Ctx,
  m: string,
  w = c.var.session.workspace,
): Promise<Monthly> {
  const db = c.env.DB,
    { from, to } = bounds(m),
    today = jakartaDate(new Date());
  const prev = prior(from, today.startsWith(m) ? today : to);
  const query = (sql: string, ...args: string[]) =>
    db.prepare(sql).bind(w, ...args);
  const totals = (start: string, end: string) =>
    query(
      `SELECT CAST(coalesce(sum(CASE WHEN t.kind='income' THEN t.amount ELSE 0 END),0) AS TEXT) income, CAST(coalesce(sum(${net}),0) AS TEXT) expenses,
 CAST(coalesce(sum(CASE WHEN t.kind='fee' THEN t.amount ELSE 0 END),0) AS TEXT) fees FROM transactions t WHERE t.workspace=? AND t.status='posted' AND t.day BETWEEN ? AND ?`,
      start,
      end,
    );
  const [
    meta,
    saved,
    cap,
    cats,
    spending,
    current,
    last,
    classes,
    goals,
    wallets,
    notes,
    pending,
    importCount,
    imports,
  ] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT revision, (SELECT max(month) FROM financial_periods p WHERE p.workspace=w.id AND p.closed=1 AND p.month>=?) lockedBy,
 (SELECT min(month) FROM financial_periods p WHERE p.workspace=w.id AND p.closed=0 AND p.month<? AND EXISTS(SELECT 1 FROM close_snapshots s WHERE s.workspace=p.workspace AND s.month=p.month)) earlier FROM workspaces w WHERE w.id=?`,
      )
      .bind(m, m, w),
    query(
      `SELECT s.report,s.revision,s.actor,s.created FROM close_snapshots s JOIN financial_periods f ON f.workspace=s.workspace AND f.month=s.month WHERE s.workspace=? AND s.month=? AND f.closed=1 ORDER BY s.revision DESC LIMIT 1`,
      m,
    ),
    query(
      "SELECT CAST(overall AS TEXT) overall FROM budget_months WHERE workspace=? AND month=?",
      m,
    ),
    db
      .prepare(
        `SELECT c.id category,c.parent,c.name,c.label,c.archived,CAST(i.amount AS TEXT) amount FROM categories c LEFT JOIN budget_items i ON i.workspace=c.workspace AND i.category=c.id AND i.month=? WHERE c.workspace=? AND c.kind='expense' ORDER BY c.name`,
      )
      .bind(m, w),
    query(
      `SELECT coalesce(c.merged,t.category) category,CAST(sum(${net}) AS TEXT) used FROM transactions t JOIN categories c ON t.workspace=c.workspace AND t.category=c.id WHERE t.workspace=? AND t.status='posted' AND t.kind IN ('expense','refund') AND t.day BETWEEN ? AND ? GROUP BY 1`,
      from,
      to,
    ),
    totals(from, to),
    totals(prev.from, prev.to),
    query(
      `SELECT coalesce(t.classification,'') key,CAST(sum(${net}) AS TEXT) amount FROM transactions t WHERE t.workspace=? AND t.status='posted' AND t.kind IN ('expense','refund','fee') AND t.day BETWEEN ? AND ? GROUP BY 1`,
      from,
      to,
    ),
    db
      .prepare(
        `SELECT g.id,g.name,g.description,g.start,g.due,g.wallet,g.paused,a.name walletName,CAST(g.target AS TEXT) target,CAST(g.monthly AS TEXT) monthly,CAST(coalesce(sum(e.delta),0) AS TEXT) allocated,CAST(coalesce(sum(CASE WHEN e.day>=? THEN e.delta ELSE 0 END),0) AS TEXT) period FROM savings_goals g LEFT JOIN goal_entries e ON e.workspace=g.workspace AND e.goal=g.id AND e.day<=? LEFT JOIN wallets a ON a.workspace=g.workspace AND a.id=g.wallet WHERE g.workspace=? AND g.start<=? GROUP BY g.id ORDER BY g.due,g.name`,
      )
      .bind(from, to, w, to),
    db
      .prepare(
        `SELECT a.id,a.name,CAST(coalesce(sum(m.delta),0) AS TEXT) balance,CAST(r.observed AS TEXT) observed,CAST(r.expected AS TEXT) expected,r.actor,r.created FROM wallets a LEFT JOIN movements m ON m.workspace=a.workspace AND m.wallet=a.id AND m.day<=? LEFT JOIN reconciliations r ON a.workspace=r.workspace AND a.id=r.wallet AND r.month=? WHERE a.workspace=? GROUP BY a.id HAVING (a.archived=0 AND a.opened<=?) OR sum(m.delta)<>0 OR max(m.day)>=? OR r.actor IS NOT NULL ORDER BY a.name`,
      )
      .bind(to, m, w, to, from),
    query(
      `SELECT n.actor,p.name,n.message,n.created FROM review_notes n JOIN members p ON p.workspace=n.workspace AND p.id=n.actor WHERE n.workspace=? AND n.month=? ORDER BY n.created DESC,n.rowid DESC LIMIT 100`,
      m,
    ),
    query(
      `SELECT (SELECT count(*) FROM transactions WHERE workspace=? AND status IN ('draft','pending_review') AND day<=?)+(SELECT count(*) FROM agent_drafts WHERE workspace=? AND status='draft' AND day<=?) n`,
      to,
      w,
      to,
    ),
    query("SELECT count(*) AS n FROM (" + unresolved + ")", to),
    query(
      "SELECT * FROM (" +
        unresolved +
        ") WHERE ?='owner' OR actor=? ORDER BY id LIMIT 50",
      to,
      c.var.session?.role ?? "agent",
      c.var.session?.id ?? "",
    ),
  ]);
  function rows<T>(result: typeof meta) {
    return result!.results as T[];
  }
  const state = meta!.results[0]!,
    revision = Number(state.revision),
    lockedBy = state.lockedBy as string | null,
    earlier = state.earlier as string | null;
  const stored = saved!.results[0];
  if (stored)
    return {
      ...JSON.parse(String(stored.report)),
      closed: true,
      version: stored.revision,
      closedBy: stored.actor,
      closedAt: stored.created,
      lockedBy,
      earlier,
      revision,
    };
  if (lockedBy === m) throw new Problem(409, "MISSING_SNAPSHOT");
  const metrics = (data: typeof current) =>
    summary(
      String(data!.results[0]!.income),
      String(data!.results[0]!.expenses),
    );
  const groups = rows<BudgetGroup>(cats);
  const amounts = new Map(
    rows<{ category: string; used: string }>(spending).map((r) => [
      r.category,
      BigInt(r.used),
    ]),
  );
  const totalsByCategory = new Map(amounts);
  for (const g of groups)
    if (g.parent)
      totalsByCategory.set(
        g.parent,
        (totalsByCategory.get(g.parent) ?? 0n) +
          (amounts.get(g.category) ?? 0n),
      );
  for (const g of groups)
    g.used = String(totalsByCategory.get(g.category) ?? 0n);
  const items = groups.flatMap((g) =>
    g.amount === null ? [] : [{ category: g.category, amount: g.amount }],
  );
  const allocated = envelopes(
    items,
    groups.map((g) => ({ ...g, archived: 0 })),
  );
  if (allocated === null) throw new Problem(409, "INVALID_BUDGET");
  return {
    month: m,
    revision,
    lockedBy,
    earlier,
    closed: false,
    closedAt: null,
    closedBy: null,
    version: null,
    groups,
    overall: (cap!.results[0]?.overall as string) ?? null,
    hasBudget: !!cap!.results.length,
    allocated,
    current: metrics(current),
    previous: metrics(last),
    fees: String(current!.results[0]!.fees),
    classes: rows(classes),
    goals: rows(goals),
    wallets: rows(wallets),
    notes: rows(notes),
    pending: Number(pending!.results[0]!.n),
    importCount: Number(importCount!.results[0]!.n),
    imports: rows(imports),
  };
}
