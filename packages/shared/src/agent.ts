import { z } from "zod";
import { name, id, money, civil, version, posting, range } from "./index";
import { month } from "./planning";

export const scopes = [
  "drafts:write",
  "drafts:read",
  "wallets:read",
  "categories:read",
  "transactions:read",
  "summary:read",
  "spending:read",
  "budgets:read",
  "reviews:read",
] as const;
export type Scope = (typeof scopes)[number];
export const permissions = {
  "GET /wallets": "wallets:read",
  "GET /categories": "categories:read",
  "GET /transactions": "transactions:read",
  "GET /summary": "summary:read",
  "GET /spending/categories": "spending:read",
  "GET /budgets/status": "budgets:read",
  "GET /reviews/monthly": "reviews:read",
  "GET /drafts": "drafts:read",
  "POST /drafts": "drafts:write",
  "POST /drafts/batch": "drafts:write",
} as const satisfies Record<string, Scope>;
export const credentialCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("issue"),
    name,
    days: z.int().min(1).max(90),
    scopes: z
      .array(z.enum(scopes))
      .min(1)
      .max(scopes.length)
      .refine((v) => new Set(v).size === v.length)
      .default(["drafts:write"]),
  }),
  z.strictObject({
    action: z.literal("rotate"),
    id,
    generation: version,
    days: z.int().min(1).max(90),
    confirm: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("revoke"),
    id,
    generation: version,
    confirm: z.literal(true),
  }),
]);
export type Credential = {
  id: string;
  name: string;
  scopes: Scope[];
  generation: number;
  created: number;
  expires: number;
  revoked: number | null;
  lastUsed: number | null;
};
const common = {
  walletId: id,
  amountIdr: money.refine((v) => v !== "0"),
  effectiveDate: civil,
  description: z.string().trim().min(1).max(120),
};
export const draft = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("expense"),
    categoryId: id,
    classification: z.enum(["needs", "wants", "goals"]).optional(),
  }),
  z.strictObject({ ...common, kind: z.literal("income"), categoryId: id }),
  z
    .strictObject({
      ...common,
      kind: z.literal("transfer"),
      destinationId: id,
      feeIdr: money.default("0"),
    })
    .refine((v) => v.walletId !== v.destinationId),
]);
export type Draft = z.output<typeof draft>;
export function toPosting(v: Draft) {
  return posting.parse({
    kind: v.kind,
    amount: v.amountIdr,
    wallet: v.walletId,
    day: v.effectiveDate,
    description: v.description,
    ...(v.kind === "transfer"
      ? { destination: v.destinationId, fee: v.feeIdr }
      : {
          category: v.categoryId,
          classification: v.kind === "expense" ? v.classification : undefined,
        }),
  });
}
export const draftBatch = z.strictObject({
  items: z.array(draft).min(1).max(10),
});
const ref = z.strictObject({ id, version });
const selection = z
  .array(ref)
  .min(1)
  .max(10)
  .refine((v) => new Set(v.map((r) => r.id)).size === v.length);
const revision = z.int().nonnegative();
export const reviewCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("edit"),
    revision,
    ...ref.shape,
    input: draft,
  }),
  z.strictObject({
    action: z.literal("reject"),
    revision,
    items: selection,
    confirm: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("approve"),
    revision,
    items: selection,
    confirm: z.literal(true),
    duplicates: z.array(id).max(10).default([]),
    confirmOverdraft: z.boolean().default(false),
    notes: z.string().trim().max(500).default(""),
  }),
]);
export type ReviewItem = {
  id: string;
  agent: string;
  name: string;
  version: number;
  input: Draft;
  warnings: string[];
  active: number;
  created: number;
};
export type Queue = { revision: number; items: ReviewItem[] };
export const monthQuery = z.strictObject({ month });
export const ownQuery = z.strictObject({ before: id.optional() });
export const txQuery = range.safeExtend({
  cursor: z.string().max(80).optional(),
});
