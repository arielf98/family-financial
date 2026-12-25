import { useQuery } from "@tanstack/react-query";
import type { Filters } from "@msf/shared";
import {
  status,
  usage,
  type Monthly,
  type BudgetGroup,
  type Command,
} from "@msf/shared/planning";
import { request } from "../api";
import type { Context } from "../ledger/model";
import { rate } from "../ledger/Overview";
import type { Translate } from "../ui";
export type Panel = {
  ctx: Context;
  r: Monthly;
  show: (filters: Filters) => void;
};
type Fields<T> = T extends Command ? Omit<T, "month" | "revision"> : never;
export type Editable = Panel & {
  save: (v: Fields<Command>) => void;
  owner: boolean;
  write: boolean;
  today: string;
};
export function useMonth(base: string, m: string, version?: number) {
  const route = version ? "/planning/history/" + version : "/planning";
  return useQuery({
    queryKey: ["ledger", route, base, m],
    queryFn: () => request<Monthly>(base + route + "?month=" + m),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
export const currency = {
  inputMode: "numeric",
  pattern: "0|[1-9][0-9]{0,11}",
  maxLength: 12,
} as const;
export const field = (data: FormData, name: string) =>
  String(data.get(name) ?? "").trim();
export const groupName = (g: BudgetGroup, t: Translate) =>
  t(g.name, g.label ?? g.name);
export function stateName(used: string, cap: string | null, t: Translate) {
  return {
    none: t("Tanpa batas", "No limit"),
    normal: t("Normal", "Normal"),
    near: t("Hampir habis", "Near limit"),
    reached: t("Batas tercapai", "Limit reached"),
    over: t("Melebihi batas", "Over budget"),
  }[status(used, cap)];
}
export function Meter({
  ctx,
  used,
  cap,
  title,
  goal = false,
}: {
  ctx: Context;
  used: string;
  cap: string | null;
  title: string;
  goal?: boolean;
}) {
  const { money, t } = ctx;
  const bps = usage(used, cap);
  return (
    <div className="meter" data-state={goal ? "normal" : status(used, cap)}>
      <div className="bar">
        <b>
          {money(BigInt(used))}
          {bps !== null && " / " + money(BigInt(cap!))}
        </b>
        <span>
          {bps !== null && rate(bps, ctx)} {!goal && stateName(used, cap, t)}
        </span>
      </div>
      {bps !== null && (
        <>
          <progress
            aria-label={title}
            value={Math.max(0, Math.min(10000, Number(bps)))}
            max={10000}
          />
          <small>
            {goal ? t("Kekurangan", "Still needed") : t("Sisa", "Remaining")} ·{" "}
            {money(
              goal && BigInt(used) > BigInt(cap!)
                ? 0n
                : BigInt(cap!) - BigInt(used),
            )}
          </small>
        </>
      )}
    </div>
  );
}
