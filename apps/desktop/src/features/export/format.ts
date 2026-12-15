/** Export and copy formats as the backend takes them (`ExportFormat`). */
import type { ExportFormat, TableRef } from "../../ipc";
import type { ExportKind } from "../../ipc";

export type ExportOptions = {
  kind: ExportKind;
  delimiter: string;
  header: boolean;
  nullText: string;
  batch: number;
};

export const DEFAULT_EXPORT: ExportOptions = {
  kind: "csv",
  delimiter: ",",
  header: true,
  nullText: "",
  batch: 100,
};

export const DELIMITERS: { value: string; label: string }[] = [
  { value: ",", label: "Comma" },
  { value: ";", label: "Semicolon" },
  { value: "\t", label: "Tab" },
  { value: "|", label: "Pipe" },
];

/** `table` names the `INSERT` target; required for that kind. */
export function toFormat(options: ExportOptions, table: TableRef | null): ExportFormat | null {
  switch (options.kind) {
    case "csv":
      return {
        kind: "csv",
        delimiter: options.delimiter,
        header: options.header,
        null: options.nullText,
      };
    case "json":
      return { kind: "json" };
    case "insert":
      return table
        ? { kind: "insert", table, batch: Math.max(1, Math.floor(options.batch)) }
        : null;
    case "markdown":
      return { kind: "markdown" };
  }
}

/** The column positions an `UPDATE` copy sends: the selected ones plus the row key's, in table
 * order, or `null` when a key column is not among `names`. */
export function updateColumns(
  names: readonly string[],
  left: number,
  right: number,
  key: readonly string[],
): number[] | null {
  const keyPositions = key.map((k) => names.indexOf(k));
  if (keyPositions.some((i) => i < 0)) return null;
  const picked = new Set([...keyPositions, ...names.map((_, i) => i).slice(left, right + 1)]);
  return [...picked].sort((a, b) => a - b);
}
