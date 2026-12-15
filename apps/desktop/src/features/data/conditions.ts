/** "Filter by this value" (task 11.8): the conditions a cell offers, and how a condition reads.
 * Pure. Values are sent as bound parameters; nothing here builds SQL. */
import type { ConditionArg, ConditionOp, TypeCategory, Value } from "../../ipc";
import { rawText } from "../../lib/value";

export type ConditionChoice = { op: ConditionOp; label: string; condition: ConditionArg };

const NULL_TESTS: readonly ConditionOp[] = ["is_null", "is_not_null"];
const COMPARISONS: readonly ConditionOp[] = ["eq", "not_eq"];
const PATTERNS: readonly ConditionOp[] = ["contains", "starts_with", "ends_with"];
/** Only the null tests: values that cannot be compared as typed or as text. */
const OPAQUE: ReadonlySet<TypeCategory> = new Set(["binary", "json", "xml", "array", "other"]);

const SYMBOL: Record<ConditionOp, string> = {
  eq: "=",
  not_eq: "≠",
  contains: "contains",
  starts_with: "starts with",
  ends_with: "ends with",
  is_null: "is NULL",
  is_not_null: "is not NULL",
};

const isTruncated = (value: Value): boolean =>
  (value.t === "text" || value.t === "json" || value.t === "xml") && value.truncated === true;

/** The operators a cell of `category` holding `value` offers, in menu order. */
export function opsFor(category: TypeCategory, value: Value): ConditionOp[] {
  if (value.t === "null" || OPAQUE.has(category)) return [...NULL_TESTS];
  if (category !== "text") return [...COMPARISONS, ...NULL_TESTS];
  // A cut value is only the start of the text: equality and "ends with" would be wrong.
  if (isTruncated(value)) return ["starts_with", "contains", ...NULL_TESTS];
  return [...COMPARISONS, ...PATTERNS, ...NULL_TESTS];
}

/** The condition for `op` on `column` from the cell's `value`. */
export function conditionFor(column: string, op: ConditionOp, value: Value): ConditionArg {
  if (NULL_TESTS.includes(op)) return { column, op };
  if (PATTERNS.includes(op)) return { column, op, value: { t: "text", v: rawText(value) } };
  return { column, op, value };
}

/** `name ≠ 'Ada'`, `email is NULL`: how a chip shows a condition. */
export function describeCondition(condition: ConditionArg): string {
  const { column, op, value } = condition;
  if (!value) return `${column} ${SYMBOL[op]}`;
  const text = value.t === "null" ? "NULL" : rawText(value);
  const shown = value.t === "text" ? `'${text}'` : text;
  return `${column} ${SYMBOL[op]} ${shown}`;
}

/** Every operator a cell offers, with its label and condition, for the menu. */
export function choicesFor(
  column: string,
  category: TypeCategory,
  value: Value,
): ConditionChoice[] {
  return opsFor(category, value).map((op) => {
    const condition = conditionFor(column, op, value);
    return { op, label: describeCondition(condition), condition };
  });
}

/** `conditions` with `next` added, unless an equal condition is already there. */
export function addCondition(
  conditions: readonly ConditionArg[],
  next: ConditionArg,
): ConditionArg[] {
  const key = JSON.stringify(next);
  return conditions.some((c) => JSON.stringify(c) === key)
    ? [...conditions]
    : [...conditions, next];
}
