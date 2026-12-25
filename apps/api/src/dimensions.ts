import type { Dimension, Metric } from "@msf/shared";
export const grouping: Record<Dimension, string> = {
  category:
    "coalesce((SELECT coalesce(parent,merged,id) FROM categories c WHERE c.workspace=t.workspace AND c.id=t.category),'')",
  subcategory: "coalesce(t.category,'')",
  member: "t.member",
  wallet: "t.wallet",
  merchant: "t.merchant",
  classification: "coalesce(t.classification,'')",
  recurrence: "coalesce(t.recurrence,'')",
};
export const eligible: Record<Metric, string> = {
  income: "t.kind='income'",
  expenses: "t.kind IN ('expense','fee','refund')",
  flow: "t.kind IN ('income','expense','fee','refund')",
};
