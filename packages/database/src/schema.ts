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
export const workspaces = table("workspaces", { id: id(), name: str("name") });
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
