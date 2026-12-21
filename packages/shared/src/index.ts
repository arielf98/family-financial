import { z } from "zod";
export const name = z
  .string()
  .trim()
  .normalize("NFKC")
  .min(1)
  .max(48)
  .regex(/^[\p{L}\p{M}\p{N} &.'()/-]+$/u)
  .transform((s) => s.replace(/ +/g, " ").trim())
  .pipe(z.string().min(1));
export const money = z.string().regex(/^(0|[1-9][0-9]{0,11})$/);
export const id = z.uuid();
export const version = z.int().positive();
export const invite = z.strictObject({
  name,
  role: z.enum(["member", "viewer"]),
});
export const icons = [
  "wallet",
  "bank",
  "cash",
  "cart",
  "home",
  "heart",
  "car",
  "gift",
] as const;
export const colors = ["emerald", "blue", "rose", "amber", "violet"] as const;
const appearance = { name, icon: z.enum(icons), color: z.enum(colors) };
export const walletKinds = [
  "bank",
  "cash",
  "ewallet",
  "savings",
  "investment",
] as const;
export const walletEdit = z.strictObject({
  ...appearance,
  kind: z.enum(walletKinds),
  owner: id,
  included: z.boolean(),
});
export const walletCreate = walletEdit.extend({ opening: money });
export const category = z.strictObject({
  ...appearance,
  kind: z.enum(["expense", "income"]),
  parent: id.nullable(),
});
export const archive = z.strictObject({ version });
export const merge = archive.extend({
  target: id,
  targetVersion: version,
  confirm: z.literal(true),
});
export type Role = "owner" | "member" | "viewer";
export type Member = { id: string; name: string; role: Role };
export type Session = Member & {
  workspace: string;
  family: string;
  expires: number;
  created: number;
};
type Base = { id: string; version: number; archived: number };
export type Wallet = Base & z.infer<typeof walletCreate> & { opened: string; balance: string };
export type Category = Base &
  z.infer<typeof category> & { label: string | null; merged: string | null };
export type Family = {
  members: Member[];
  wallets: Wallet[];
  categories: Category[];
};
export function total(wallets: Wallet[]) {
  return wallets.reduce(
    (sum, w) => (w.included && !w.archived ? sum + BigInt(w.balance) : sum),
    0n,
  );
}
export function jakartaDate(now: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    dateStyle: "short",
  }).format(now);
}

// Decimal strings at the JSON boundary, integer math everywhere else.
export const civil=z.iso.date().refine(day=>day>='1900-01-01')
const text=(length:number)=>z.string().trim().max(length).default('')
const fields={
 amount:money.refine(s=>s!=='0'),day:civil,wallet:id,
 kind:z.enum(['income','expense','transfer','refund']),
 destination:id.nullable().default(null),category:id.nullable().default(null),
 member:id.optional(),description:text(120),merchant:text(80),notes:text(500),tags:text(100),reference:text(64),
 classification:z.enum(['needs','wants','goals']).nullable().default(null),
 related:id.nullable().default(null),fee:money.default('0'),
 confirmOverdraft:z.boolean().default(false),confirmDuplicate:z.boolean().default(false)
}
export const posting=z.strictObject(fields).refine(row=>{
 if(row.kind==='transfer')return row.destination!==null&&row.destination!==row.wallet&&!row.category&&!row.related&&!row.classification
 if(row.destination||row.fee!=='0')return false
 if(row.kind==='refund')return !!row.related&&!row.category&&!row.classification
 return !!row.category&&!row.related&&(row.kind==='expense'||!row.classification)
})
export const editPosting=posting.safeExtend({version})
export const voidPosting=z.strictObject({version,confirmOverdraft:z.boolean().default(false),notes:text(500)})
export type Posting=z.output<typeof posting>
export type Transaction=Omit<Posting,'kind'|'confirmOverdraft'|'confirmDuplicate'> & {
 id:string;kind:Posting['kind']|'opening'|'fee';creator:string;created:number;source:string;version:number;status:'posted'|'voided';replaces:string|null;member:string
}
export type History={events:{action:string;actor:string;created:number;resource:string}[];versions:Transaction[]}
export type Summary={income:string;expenses:string;flow:string;savingsBps:string|null}
export type Dashboard={current:string;periodEnd:string;summary:Summary;previous:Summary;previousFrom:string;previousTo:string;spending:{category:string|null;amount:string}[];recent:Transaction[]}
export type Page={items:Transaction[];next:string|null}
export function summary(income:string,expenses:string):Summary{
 const received=BigInt(income),flow=received-BigInt(expenses)
 const abs=flow<0n?-flow:flow
 const rate=received===0n?null:((abs*10000n+received/2n)/received*(flow<0n?-1n:1n)).toString()
 return {income,expenses,flow:flow.toString(),savingsBps:rate}
}
export function shift(day:string,byDays:number){
 const date=new Date(day+'T00:00:00Z')
 date.setUTCDate(date.getUTCDate()+byDays)
 return date.toISOString().slice(0,10)
}
export function monthStart(day:string,offset=0){
 const date=new Date(day.slice(0,7)+'-01T00:00:00Z')
 date.setUTCMonth(date.getUTCMonth()+offset)
 return date.toISOString().slice(0,10)
}
export function prior(from:string,to:string){
 if(from.endsWith('-01')&&from.slice(0,7)===to.slice(0,7)){
 const start=monthStart(from,-1)
 const end=shift(from,-1)
 const sameDay=start.slice(0,8)+to.slice(8)
 return {from:start,to:shift(to,1).endsWith('-01')||sameDay>end?end:sameDay}
 }
 const days=(Date.parse(to)-Date.parse(from))/86400000+1
 return {from:shift(from,-days),to:shift(from,-1)}
}
export function validRange({from,to}:{from:string;to:string}){return from<=to&&to<=shift(from,365)}
export const range=z.strictObject({from:civil,to:civil}).refine(validRange)
export const filters=range.safeExtend({
 q:z.string().trim().max(80).optional(),wallet:id.optional(),category:id.optional(),member:id.optional(),
 kind:z.enum(['expense','income','transfer','fee','refund','opening']).optional(),
 status:z.enum(['posted','voided','all']).default('posted'),order:z.enum(['asc','desc']).default('desc'),
 min:money.optional(),max:money.optional(),merchant:z.string().max(80).optional(),tag:z.string().max(48).optional(),
 source:z.enum(['manual','system']).optional(),cursor:z.string().max(80).optional(),limit:z.int().min(1).max(100).default(25)
}).refine(v=>!v.min||!v.max||BigInt(v.min)<=BigInt(v.max))
export type Filters=z.input<typeof filters>
