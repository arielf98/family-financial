import Papa from "papaparse";
import {
  csvLimit,
  csvRow,
  civil,
  jakartaDate,
  money,
  type Category,
  type CsvRow,
} from "@msf/shared";
import { z } from "zod";

export const fileLimit = 2 * 1024 * 1024;
export function readCsv(text: string, delimiter: string) {
  if (!text || text.includes("\0") || text.includes("\uFFFD"))
    throw Error("BAD_CSV");
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    delimiter,
    delimitersToGuess: [",", ";", "\t", "|"],
    skipEmptyLines: "greedy",
    preview: csvLimit + 2,
  });
  const [head, ...data] = result.data;
  if (data.length > csvLimit) throw Error("LIMIT");
  if (
    !head ||
    head.length < 2 ||
    head.length > 50 ||
    !data.length ||
    head.some((h) => !h.trim() || h.length > 100) ||
    result.errors.length ||
    data.some((r) => r.length !== head.length || r.some((c) => c.length > 1024))
  )
    throw Error("BAD_CSV");
  head.forEach((h, i) => {
    if (
      ["currency", "mata uang", "ccy"].includes(h.trim().toLowerCase()) &&
      data.some((row) => !["IDR", "RP"].includes(row[i]!.trim().toUpperCase()))
    )
      throw Error("CURRENCY");
  });
  return { head: head.map((x) => x.trim()), data };
}
export type Grid = ReturnType<typeof readCsv>;
export const columns = [
  "date",
  "amount",
  "debit",
  "credit",
  "description",
  "category",
  "merchant",
  "reference",
] as const;
export type Column = (typeof columns)[number];
const index = z.int().min(-1).max(49);
export const template = z.strictObject({
  date: index,
  amount: index,
  debit: index,
  credit: index,
  description: index,
  category: index,
  merchant: index,
  reference: index,
  format: z.enum(["ymd", "dmy", "mdy"]),
  locale: z.enum(["id", "en"]),
  split: z.boolean(),
  invert: z.boolean(),
});
export type Mapping = z.infer<typeof template>;
export function guess(head: string[]): Mapping {
  const names = head.map((c) => c.trim().toLowerCase());
  const field = (...labels: string[]) =>
    names.findIndex((n) => labels.includes(n));
  const debit = field("debit", "debet"),
    credit = field("credit", "kredit");
  return {
    date: field("tanggal", "date", "day"),
    amount: field("amount", "nominal", "jumlah"),
    description: field("description", "deskripsi", "keterangan"),
    merchant: field("merchant", "pedagang"),
    category: field("category", "kategori"),
    reference: field("reference", "referensi", "ref"),
    debit,
    credit,
    format: "ymd",
    locale: "id",
    split: debit >= 0 && credit >= 0,
    invert: false,
  };
}
export function validMap(m: Mapping, n: number) {
  const required = m.split ? [m.date, m.credit, m.debit] : [m.date, m.amount];
  const used = [
    ...required,
    m.description,
    m.merchant,
    m.category,
    m.reference,
  ].filter((i) => i >= 0);
  return (
    required.every((i) => i >= 0) &&
    used.every((i) => i < n) &&
    new Set(used).size === used.length
  );
}
export function parseAmount(raw: string, locale: Mapping["locale"]) {
  const input = raw.trim().replace(/^(?:IDR|Rp)\s*/i, "");
  const normalized =
    locale === "id"
      ? input.replace(/[.,]/g, (s) => (s === "." ? "," : "."))
      : input;
  if (
    !/^[+-]?(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.0{1,2})?$/.test(normalized)
  )
    return null;
  const value = normalized
    .split(".")[0]!
    .replaceAll(",", "")
    .replace(/^[+-]/, "")
    .replace(/^0+(?=\d)/, "");
  if (!money.safeParse(value).success) return null;
  return BigInt(value) * (normalized.startsWith("-") ? -1n : 1n);
}
function parseDay(raw: string, format: Mapping["format"]) {
  const bits = raw.trim().split(/[./-]/);
  if (bits.length !== 3) return "";
  const [y, m, d] =
    format === "ymd"
      ? bits
      : format === "dmy"
        ? [bits[2], bits[1], bits[0]]
        : [bits[2], bits[0], bits[1]];
  const day = [y, m?.padStart(2, "0"), d?.padStart(2, "0")].join("-");
  return civil.safeParse(day).success ? day : "";
}
export type Draft = CsvRow & {
  skip: boolean;
  rawDate: string;
  rawAmount: string;
  rawCategory: string;
};
export function normalize(
  row: string[],
  m: Mapping,
  line: number,
  categories: Category[],
): Draft {
  const get = (k: Column) => (row[m[k]] ?? "").trim();
  const debit = parseAmount(get("debit") || "0", m.locale),
    credit = parseAmount(get("credit") || "0", m.locale);
  const signed = m.split
    ? credit !== null &&
      debit !== null &&
      credit >= 0n &&
      debit >= 0n &&
      !!credit !== !!debit
      ? credit - debit
      : null
    : parseAmount(get("amount"), m.locale);
  const delta = (signed ?? 0n) * (m.invert ? -1n : 1n),
    kind = delta > 0n ? "income" : "expense";
  const rawCategory = get("category"),
    target = rawCategory.toLowerCase();
  const matches = categories.filter(
    (c) =>
      target &&
      c.kind === kind &&
      !c.archived &&
      (c.name.toLowerCase() === target || c.label?.toLowerCase() === target),
  );
  return {
    line,
    day: parseDay(get("date"), m.format),
    amount: delta === 0n ? "" : String(delta < 0n ? -delta : delta),
    kind,
    category: matches.length === 1 ? matches[0]!.id : "",
    description: get("description"),
    merchant: get("merchant"),
    reference: get("reference"),
    skip: false,
    rawDate: get("date"),
    rawAmount: m.split
      ? [get("debit"), get("credit")].join(" / ")
      : get("amount"),
    rawCategory,
  };
}
export function validateDraft(d: Draft, today = jakartaDate(new Date())) {
  const {
    line,
    day,
    kind,
    amount,
    category,
    merchant,
    reference,
    description,
  } = d;
  const data = csvRow.safeParse({
    line,
    day,
    kind,
    amount,
    category,
    merchant,
    reference,
    description,
  });
  return day <= today && data.success ? data.data : null;
}
export function safeCsv(rows: string[][]) {
  const safe = rows.map((row) =>
    row.map((cell) =>
      /^[\s\p{C}]*[=+@\-−＝＋＠－]|^[\s\p{C}]*[\r\n\t]/u.test(cell)
        ? "'" + cell
        : cell,
    ),
  );
  return "\uFEFF" + Papa.unparse(safe, { quotes: true, newline: "\r\n" });
}
export function download(text: string, filename: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
