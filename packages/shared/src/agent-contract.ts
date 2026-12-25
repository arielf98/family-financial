// Contract generation runs in tests only. Keep schema conversion out of the Worker.
import { z } from "zod";
import { id, civil, version, range } from "./index";
import {
  permissions,
  draft,
  draftBatch,
  monthQuery,
  txQuery,
  ownQuery,
} from "./agent";

const signed = z.string().regex(/^(0|-?[1-9][0-9]*)$/);
const totals = z.strictObject({
  income: signed,
  expenses: signed,
  flow: signed,
  savingsBps: signed.nullable(),
});
const cap = {
  used: signed,
  limit: signed.nullable(),
  usageBps: signed.nullable(),
  status: z.enum(["none", "normal", "near", "reached", "over"]),
};
const receipt = z.strictObject({
  id,
  status: z.literal("draft"),
  warnings: z.array(z.literal("REVIEW_REQUIRED")),
});
const info = { id, name: z.string(), kind: z.string() };
const responses = {
  "GET /wallets": z.array(z.strictObject(info)),
  "GET /categories": z.array(
    z.strictObject({ ...info, parent: id.nullable() }),
  ),
  "POST /drafts": receipt,
  "POST /drafts/batch": z.strictObject({
    items: z.array(receipt).min(1).max(10),
  }),
  "GET /drafts": z.strictObject({
    items: z
      .array(
        z.strictObject({
          id,
          status: z.enum(["draft", "approved", "rejected"]),
          created: z.int(),
          version,
        }),
      )
      .max(25),
    nextCursor: id.nullable(),
  }),
  "GET /transactions": z.strictObject({
    items: z
      .array(
        z.strictObject({
          id,
          kind: z.enum([
            "opening",
            "expense",
            "income",
            "transfer",
            "fee",
            "refund",
          ]),
          amountIdr: signed,
          effectiveDate: civil,
          walletId: id,
          categoryId: id.nullable(),
          destinationId: id.nullable(),
          source: z.string(),
          description: z.string(),
        }),
      )
      .max(25),
    nextCursor: z.string().nullable(),
  }),
  "GET /summary": totals,
  "GET /spending/categories": z.array(
    z.strictObject({
      categoryId: z.union([id, z.literal("")]),
      amountIdr: signed,
    }),
  ),
  "GET /budgets/status": z.strictObject({
    ...monthQuery.shape,
    ...cap,
    categories: z.array(z.strictObject({ categoryId: id, ...cap })),
  }),
  "GET /reviews/monthly": z.strictObject({
    ...monthQuery.shape,
    closed: z.boolean(),
    current: totals,
    previous: totals,
    reconciled: z.boolean(),
    pending: z.int().nonnegative(),
  }),
} satisfies Record<keyof typeof permissions, z.ZodType>;
type Route = keyof typeof permissions;
export function responseSchema(route: Route) {
  return z.strictObject({ data: responses[route], requestId: id });
}
const query: Partial<Record<Route, z.ZodObject>> = {
  "GET /drafts": ownQuery,
  "GET /transactions": txQuery,
  "GET /summary": range,
  "GET /spending/categories": range,
  "GET /budgets/status": monthQuery,
  "GET /reviews/monthly": monthQuery,
};
const describe: Record<Route, string> = {
  "GET /wallets": "List active wallets without balances",
  "GET /categories": "List active categories and parents",
  "GET /drafts": "List own submission statuses. Pass nextCursor as before",
  "POST /drafts": "Submit one draft for human review",
  "POST /drafts/batch": "Submit one to ten drafts atomically for human review",
  "GET /transactions":
    "List posted entries, including separate fee rows. Pass nextCursor as cursor",
  "GET /summary": "Get net totals. Savings rate is in basis points",
  "GET /spending/categories":
    "Get net spending grouped by parent. Empty category denotes fees",
  "GET /budgets/status":
    "Get limits, signed spending and utilization in basis points",
  "GET /reviews/monthly": "Compare monthly totals without private notes",
};
function schema(value: z.ZodType) {
  const result = z.toJSONSchema(value, {
    target: "draft-2020-12",
    io: "input",
  });
  delete result.$schema;
  return result;
}
const content = (value: z.ZodType) => ({
  "application/json": { schema: schema(value) },
});
export function openApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const key of Object.keys(permissions) as Route[]) {
    const [method, path] = key.split(" ") as [string, string];
    const post = method === "POST",
      fields = query[key]?.shape ?? {};
    const parameters = post
      ? [
          {
            name: "Idempotency-Key",
            in: "header",
            required: true,
            schema: schema(id),
          },
        ]
      : Object.entries(fields).map(([name, v]) => ({
          name,
          in: "query",
          required: !v.safeParse(undefined).success,
          schema: schema(v as z.ZodType),
        }));
    const operation = {
      summary: describe[key],
      operationId:
        method.toLowerCase() +
        path.replace(/\/([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      "x-required-scope": permissions[key],
      parameters,
      ...(post
        ? {
            requestBody: {
              required: true,
              description:
                "Use positive whole IDR. Distinct wallets are required for transfers. Use active category IDs for income and expenses. Dates cannot be in the future or locked.",
              content: content(path === "/drafts" ? draft : draftBatch),
            },
          }
        : {}),
      responses: {
        [post ? "201" : "200"]: {
          description: post
            ? "Durable receipt. Balance is unchanged."
            : "Scoped response",
          content: content(responseSchema(key)),
        },
        default: { $ref: "#/components/responses/Error" },
      },
    };
    (paths[path] ??= {})[method.toLowerCase()] = operation;
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "My Small Family agent API",
      version: "1.0.0",
      description:
        "Local server clients only. Omit Origin. Use calendar dates in Asia/Jakarta, inclusive ranges of at most 366 days and JSON bodies up to 32 KiB. Each operation needs its listed scope. Separate human approval is required before posting.",
    },
    servers: [{ url: "http://127.0.0.1:8787/api/v1/agent" }],
    security: [{ agentBearer: [] }],
    paths,
    components: {
      securitySchemes: {
        agentBearer: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "Opaque agent key",
        },
      },
      responses: {
        Error: {
          description:
            "Request denied or invalid. See docs/API.md for response codes.",
          content: content(
            z.strictObject({
              error: z.strictObject({ code: z.string() }),
              requestId: id,
            }),
          ),
        },
      },
    },
  };
}
