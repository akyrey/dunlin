/** Each table's column layout (task 11.9): widths, order, hidden and frozen columns, kept in
 * localStorage under `dunlin.layout.<connection id>.<schema>.<table>`. A UI convenience, like
 * pins: an unreadable entry starts over, and columns that are gone are dropped when it is read. */
import { EMPTY_LAYOUT, type GridLayout, pruneLayout } from "@roost/grid";

import type { TableRef } from "../../ipc";

const PREFIX = "dunlin.layout.";

export function layoutKey(connectionId: string, table: TableRef): string {
  const space = table.namespace.schema ?? table.namespace.catalog ?? "";
  return `${PREFIX}${connectionId}.${space}.${table.name}`;
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isWidths = (value: unknown): value is Record<string, number> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((width) => typeof width === "number" && Number.isFinite(width));

/** `value` as a layout, or `null` when it is not one. */
function asLayout(value: unknown): GridLayout | null {
  if (typeof value !== "object" || value === null) return null;
  const { widths, order, hidden, frozen } = value as Record<string, unknown>;
  if (!isWidths(widths) || !isStrings(order) || !isStrings(hidden)) return null;
  if (frozen !== null && typeof frozen !== "string") return null;
  return { widths, order, hidden, frozen };
}

/** The layout saved under `key`, without columns that are not among `names`. */
export function loadLayout(key: string, names: readonly string[]): GridLayout {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return EMPTY_LAYOUT;
    const layout = asLayout(JSON.parse(raw));
    return layout ? pruneLayout(layout, names) : EMPTY_LAYOUT;
  } catch {
    // An unreadable layout is not worth failing over: show the table as it comes.
    return EMPTY_LAYOUT;
  }
}

export function saveLayout(key: string, layout: GridLayout): void {
  try {
    localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    // A full or disabled storage only loses the layout after the table is closed.
  }
}
