/** The selection summary in the status bar (task 11.11): count, and for numbers sum, average,
 * minimum and maximum. Pure. Integers are summed exactly as `BigInt` (they cross IPC as
 * strings, D-003); a float or decimal makes the result approximate. */
import type { Range } from "@roost/grid";

import type { Value } from "../../ipc";

/** Above this many selected cells only the count is shown, so the UI never stalls. */
export const MAX_SUMMARY_CELLS = 100_000;

export type SelectionSummary = {
  /** Non-null values. */
  count: number;
  nulls: number;
  /** Present when every non-null value is a number. */
  numbers: {
    sum: string;
    average: string;
    min: string;
    max: string;
    /** A float or decimal took part, so the figures are rounded. */
    approximate: boolean;
  } | null;
  /** The selection was too large to add up. */
  capped: boolean;
};

type Totals = { exact: bigint; float: number; approximate: boolean; min: number; max: number };

const isInteger = (value: Value): value is { t: "int" | "uint"; v: string } =>
  value.t === "int" || value.t === "uint";

const isNumeric = (value: Value): boolean =>
  isInteger(value) || value.t === "float" || value.t === "decimal";

function cells(rows: readonly (readonly Value[])[], range: Range): Value[] {
  return rows
    .slice(range.top, range.bottom + 1)
    .flatMap((row) => row.slice(range.left, range.right + 1));
}

function totals(values: readonly Value[]): Totals | null {
  let total: Totals = { exact: 0n, float: 0, approximate: false, min: Infinity, max: -Infinity };
  for (const value of values) {
    if (!isNumeric(value) || !("v" in value) || typeof value.v !== "string") return null;
    const number = Number(value.v);
    if (Number.isNaN(number)) return null;
    total = {
      exact: isInteger(value) ? total.exact + BigInt(value.v) : total.exact,
      float: isInteger(value) ? total.float : total.float + number,
      approximate: total.approximate || !isInteger(value),
      min: Math.min(total.min, number),
      max: Math.max(total.max, number),
    };
  }
  return total;
}

const round = (n: number): string => String(Number(n.toPrecision(15)));

/** The extremes, exact for integers (a `Number` would round past 2^53). */
function extremes(values: readonly Value[]): { min: string; max: string } {
  if (!values.every(isInteger)) {
    const numbers = values.map((v) => Number("v" in v ? v.v : NaN));
    return { min: round(Math.min(...numbers)), max: round(Math.max(...numbers)) };
  }
  const ints = values.map((v) => BigInt(v.v));
  const pick = (better: (a: bigint, b: bigint) => boolean) =>
    ints.reduce((best, n) => (better(n, best) ? n : best)).toString();
  return { min: pick((a, b) => a < b), max: pick((a, b) => a > b) };
}

function figures(values: readonly Value[]): SelectionSummary["numbers"] {
  const total = totals(values);
  if (!total || values.length === 0) return null;
  const { min, max } = extremes(values);
  if (!total.approximate) {
    const count = BigInt(values.length);
    const whole = total.exact / count;
    const average =
      total.exact % count === 0n ? whole.toString() : round(Number(total.exact) / values.length);
    return { sum: total.exact.toString(), average, min, max, approximate: false };
  }
  const sum = Number(total.exact) + total.float;
  return { sum: round(sum), average: round(sum / values.length), min, max, approximate: true };
}

/** The summary of `range` in `rows`, or `null` for a single cell or no selection. */
export function summarize(
  rows: readonly (readonly Value[])[],
  range: Range | null,
): SelectionSummary | null {
  if (!range) return null;
  const size = (range.bottom - range.top + 1) * (range.right - range.left + 1);
  if (size < 2) return null;
  if (size > MAX_SUMMARY_CELLS) {
    return { count: size, nulls: 0, numbers: null, capped: true };
  }
  const selected = cells(rows, range);
  const present = selected.filter((v) => v.t !== "null");
  return {
    count: present.length,
    nulls: selected.length - present.length,
    numbers: figures(present),
    capped: false,
  };
}

/** `12 values, 3 null · Sum 42 · Avg 3.5 · Min 1 · Max 9`. */
export function describeSummary(summary: SelectionSummary): string {
  if (summary.capped) return `${summary.count.toLocaleString("en-US")} cells`;
  const nulls = summary.nulls > 0 ? `, ${String(summary.nulls)} null` : "";
  const head = `${summary.count.toLocaleString("en-US")} ${summary.count === 1 ? "value" : "values"}${nulls}`;
  const n = summary.numbers;
  if (!n) return head;
  const approx = n.approximate ? "≈" : "";
  return `${head} · Sum ${approx}${n.sum} · Avg ${approx}${n.average} · Min ${n.min} · Max ${n.max}`;
}
