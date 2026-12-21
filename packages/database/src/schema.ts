import { sql } from "drizzle-orm";
import {
  sqliteTable as table,
  text,
  integer,
  check,
  foreignKey,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
const id = () => text("id").primaryKey();
const str = (name: string) => text(name).notNull();
const num = (name: string) => integer(name).notNull();
const role = () =>
  text("role", { enum: ["owner", "member", "viewer"] }).notNull();
const exp = () => num("expires");
export const workspaces = table("workspaces", { id: id(), name: str("name"), revision:num("revision").default(0) });
const space = () => str("workspace").references(() => workspaces.id);
export const members = table(
  "members",
  {
    id: id(),
    workspace: space(),
    name: str("name"),
    role: role(),
    disabled: num("disabled").default(0),
  },
  (t) => [
    uniqueIndex("membership").on(t.workspace, t.id),
    check("roles", sql`role IN ('owner','member','viewer')`),
  ],
);
const user = () => str("member").references(() => members.id);
export const invitations = table(
  "invitations",
  {
    digest: text("digest").primaryKey(),
    workspace: space(),
    name: str("name"),
    role: role(),
    expires: exp(),
    issuer: text("issuer"),
    claimed: integer("claimed"),
  },
  (t) => [
    foreignKey({
      columns: [t.workspace, t.issuer],
      foreignColumns: [members.workspace, members.id],
    }),
    check(
      "issuer_guard",
      sql`(role='owner' AND issuer IS NULL) OR (role IN ('member','viewer') AND issuer IS NOT NULL)`,
    ),
    index("invite_exp").on(t.expires),
  ],
);
export const passkeys = table(
  "passkeys",
  {
    id: id(),
    member: user(),
    publicKey: str("public_key"),
    counter: num("counter"),
  },
  (t) => [index("keys_member").on(t.member)],
);
export const challenges = table(
  "challenges",
  {
    id: id(),
    challenge: str("challenge"),
    purpose: str("purpose"),
    principal: str("principal"),
    origin: str("origin"),
    expires: exp(),
  },
  (t) => [index("challenge_exp").on(t.expires)],
);
export const sessions = table(
  "sessions",
  {
    digest: text("digest").primaryKey(),
    member: user(),
    expires: exp(),
    created: num("created"),
  },
  (t) => [
    index("session_exp").on(t.expires),
    index("sessions_member").on(t.member),
  ],
);
export const limits = table(
  "limits",
  { bucket: text("bucket").primaryKey(), count: num("count"), expires: exp() },
  (t) => [index("limit_exp").on(t.expires)],
);
const resource = () => ({
  id: id(),
  workspace: space(),
  name: str("name"),
  normalized: str("normalized"),
  kind: str("kind"),
  color: str("color"),
  icon: str("icon"),
  archived: num("archived").default(0),
  version: num("version").default(1),
});
export const wallets = table(
  "wallets",
  {
    ...resource(),
    owner: str("owner"),
    included: num("included"),
    opening: num("opening"),
    opened: str("opened"),
  },
  (t) => [
    foreignKey({
      columns: [t.workspace, t.owner],
      foreignColumns: [members.workspace, members.id],
    }),
    uniqueIndex("wallet_name")
      .on(t.workspace, t.normalized)
      .where(sql`archived=0`),
    uniqueIndex("wallet_scope").on(t.workspace, t.id),
    check(
      "positive_opening",
      sql`typeof(opening)='integer' AND opening BETWEEN 0 AND 999999999999`,
    ),
    check("archive_zero", sql`archived=0 OR opening=0`),
  ],
);
export const categories = table(
  "categories",
  {
    ...resource(),
    parent: text("parent"),
    merged: text("merged"),
    label: text("label"),
  },
  (t) => [
    uniqueIndex("category_scope").on(t.workspace, t.id),
    uniqueIndex("root_name")
      .on(t.workspace, t.kind, t.normalized)
      .where(sql`archived=0 AND parent IS NULL`),
    uniqueIndex("child_name")
      .on(t.workspace, t.kind, t.parent, t.normalized)
      .where(sql`archived=0 AND parent IS NOT NULL`),
    index("category_children").on(t.workspace, t.parent),
    foreignKey({
      columns: [t.workspace, t.parent],
      foreignColumns: [t.workspace, t.id],
    }),
    foreignKey({
      columns: [t.workspace, t.merged],
      foreignColumns: [t.workspace, t.id],
    }),
    check(
      "category_type",
      sql`kind in ('expense','income') AND (merged IS NULL OR (merged<>id AND archived=1)) AND (parent IS NULL OR parent<>id)`,
    ),
  ],
);
export const audit = table(
  "audit",
  {
    id: id(),
    workspace: space(),
    actor: str("actor"),
    action: str("action"),
    resource: str("resource"),
    created: num("created"),
    requestId: str("request_id"),
    before: text("before"),
    after: text("after"),
    operation: text("operation"),
    digest: text("digest"),
  },
  (t) => [
    foreignKey({
      columns: [t.workspace, t.actor],
      foreignColumns: [members.workspace, members.id],
    }),
    uniqueIndex("audit_operation").on(t.workspace, t.actor, t.operation),
    index("audit_resource").on(t.workspace, t.resource, t.created),
  ],
);

export const periods=table('financial_periods',{
 workspace:space(),month:str('month'),closed:num('closed').default(0)
},t=>[uniqueIndex('period_scope').on(t.workspace,t.month),check('period_close',sql`closed in (0,1)`)])
export const transactions=table('transactions',{
 id:id(),workspace:space(),kind:str('kind'),amount:num('amount'),day:str('day'),wallet:str('wallet'),destination:text('destination'),category:text('category'),member:str('member'),creator:str('creator'),created:num('created'),source:str('source').default('manual'),status:str('status').default('posted'),version:num('version').default(1),description:str('description').default(''),merchant:str('merchant').default(''),notes:str('notes').default(''),tags:str('tags').default(''),reference:str('reference').default(''),classification:text('classification'),related:text('related'),replaces:text('replaces')
},t=>[
 uniqueIndex('tx_scope').on(t.workspace,t.id),
 uniqueIndex('tx_opening').on(t.workspace,t.wallet).where(sql`kind='opening'`),
 uniqueIndex('tx_replaced').on(t.workspace,t.replaces),
 uniqueIndex('tx_fee').on(t.workspace,t.related).where(sql`kind='fee'`),
 index('tx_dates').on(t.workspace,t.day,t.created,t.id),
 index('tx_posted').on(t.workspace,t.status,t.day),
 index('tx_wallet').on(t.workspace,t.wallet,t.status,t.day),
 index('tx_destination').on(t.workspace,t.destination,t.status,t.day),
 index('tx_categories').on(t.workspace,t.category,t.status,t.day),
 index('tx_related').on(t.workspace,t.related,t.status),
 foreignKey({columns:[t.workspace,t.wallet],foreignColumns:[wallets.workspace,wallets.id]}),
 foreignKey({columns:[t.workspace,t.destination],foreignColumns:[wallets.workspace,wallets.id]}),
 foreignKey({columns:[t.workspace,t.category],foreignColumns:[categories.workspace,categories.id]}),
 foreignKey({columns:[t.workspace,t.member],foreignColumns:[members.workspace,members.id]}),
 foreignKey({columns:[t.workspace,t.creator],foreignColumns:[members.workspace,members.id]}),
 foreignKey({columns:[t.workspace,t.related],foreignColumns:[t.workspace,t.id]}),
 foreignKey({columns:[t.workspace,t.replaces],foreignColumns:[t.workspace,t.id]}),
 check('tx_integer',sql`typeof(amount)='integer' AND amount BETWEEN 1 AND 999999999999`),
 check('tx_day',sql`length(day)=10 AND date(day,'+0 days') IS day`),
 check('tx_status',sql`status IN ('posted','voided','draft','rejected','pending_review')`),
 check('tx_shape',sql`(kind='transfer' AND destination IS NOT NULL AND destination<>wallet AND category IS NULL AND related IS NULL)
 OR (destination IS NULL AND (
 (kind IN ('income','expense') AND category IS NOT NULL AND related IS NULL)
 OR (kind='refund' AND category IS NOT NULL AND related IS NOT NULL)
 OR (kind='fee' AND related IS NOT NULL AND category IS NULL)
 OR (kind='opening' AND category IS NULL AND related IS NULL AND status='posted' AND source='system')
 ))`)
])
