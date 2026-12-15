/** Filter presets (task 11.9): what a preset saves, and reading it back. Pure.
 *
 * The store keeps the state as an opaque JSON object, so this module owns its shape and reads
 * it defensively: a preset written by another version, or edited by hand, may not match. */
import type { ConditionArg, ConditionOp, SortKey, Value } from "../../ipc";

export type PresetState = {
  filter: string;
  conditions: ConditionArg[];
  sort: SortKey[];
};

const OPS: ReadonlySet<string> = new Set<ConditionOp>([
  "eq",
  "not_eq",
  "contains",
  "starts_with",
  "ends_with",
  "is_null",
  "is_not_null",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readSort(value: unknown): SortKey | null {
  if (!isRecord(value)) return null;
  const { column, descending } = value;
  return typeof column === "string" && typeof descending === "boolean"
    ? { column, descending }
    : null;
}

function readCondition(value: unknown): ConditionArg | null {
  if (!isRecord(value)) return null;
  const { column, op, value: operand } = value;
  if (typeof column !== "string" || typeof op !== "string" || !OPS.has(op)) return null;
  const typedOp = op as ConditionOp;
  if (operand === undefined) return { column, op: typedOp };
  // The backend checks the value's payload when the preset is used.
  if (!isRecord(operand) || typeof operand.t !== "string") return null;
  return { column, op: typedOp, value: operand as Value };
}

/** Every item, or nothing: a half-read list would filter differently from what was saved. */
function readAll<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.every((item): item is T => item !== null) ? items : null;
}

/** The preset's state, or `null` when it cannot be read. */
export function parsePreset(state: string): PresetState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(state);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const filter = parsed.filter ?? "";
  const conditions = readAll(parsed.conditions, readCondition);
  const sort = readAll(parsed.sort, readSort);
  if (typeof filter !== "string" || !conditions || !sort) return null;
  return { filter, conditions, sort };
}

export function serializePreset(state: PresetState): string {
  return JSON.stringify({
    filter: state.filter,
    conditions: state.conditions,
    sort: state.sort,
  });
}

/** Whether there is anything worth saving. */
export const isEmptyPreset = (state: PresetState): boolean =>
  !state.filter.trim() && state.conditions.length === 0 && state.sort.length === 0;
