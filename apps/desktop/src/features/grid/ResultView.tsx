import { type ReactNode, useEffect, useId, useMemo, useState } from "react";

import type { ColumnMeta, SortKey, TableRef, Value } from "../../ipc";
import { CopyAs } from "../export/CopyAs";
import type { TableSource } from "../export/ExportDialog";
import { lazyPanel } from "../../lib/lazyPanel";
import { rowsToJson } from "../../lib/json";
import { LazyReadOnlyCode as ReadOnlyCode } from "../editor/lazy";

const ExportDialog = lazyPanel(async () => (await import("../export/ExportDialog")).ExportDialog);
const CellViewer = lazyPanel(async () => (await import("./CellViewer")).CellViewer);
import { DataGrid, type GridColumn, type GridEditing } from "./DataGrid";
import {
  type CellPos,
  ColumnPicker,
  type MenuItem,
  EMPTY_LAYOUT,
  type SelectionRange,
  describeSummary,
  displayColumns,
} from "@roost/grid";
import { useSelectionSummary } from "./summaryStore";
import { useGridLayout } from "./useGridLayout";

export type ViewMode = "grid" | "json";

type Props = {
  columns: GridColumn[];
  rows: Value[][];
  rowOffset?: number;
  sort?: SortKey[];
  onSort?: (column: string, additive: boolean) => void;
  onFollow?: (cell: CellPos) => void;
  /** Loads a truncated cell in full; `null` when rows cannot be addressed. */
  loadFull: ((cell: CellPos) => (() => Promise<Value>) | null) | null;
  noFullReason: string;
  /** Extra controls for the toolbar (page controls, counts). */
  toolbar?: ReactNode;
  resetKey?: unknown;
  onSelectionChange?: (range: SelectionRange | null) => void;
  /** The focused cell changed. */
  onFocusCell?: (cell: CellPos | null) => void;
  /** The app's items for a cell's context menu, after the grid's own. */
  cellMenu?: (cell: CellPos) => MenuItem[];
  edit?: GridEditing;
  /** Copy-as and export (task 8.4, 8.5); absent where rows cannot be exported. */
  exportSource?: ExportSource;
  /** Where the column layout is kept between visits (a table's data); without it the layout
   * lasts while the result is shown. */
  layoutKey?: string;
};

export type ExportSource = {
  sessionId: string;
  name: string;
  columns: ColumnMeta[];
  table?: TableSource;
  /** The table the rows are from, when not a table view (an editable query result). */
  target?: TableRef;
  /** The row key, where rows can be addressed: copying as SQL UPDATE needs it. */
  updateKey?: readonly string[];
};

/** A result as a grid or as JSON, with the cell viewer for the selected cell (6.9, 6.10, 6.13). */
export function ResultView({
  layoutKey,
  cellMenu,
  resetKey,
  onSelectionChange,
  onFocusCell,
  exportSource,
  edit,
  columns,
  rows,
  rowOffset,
  sort,
  onSort,
  onFollow,
  loadFull,
  noFullReason,
  toolbar,
}: Props) {
  const [mode, setMode] = useState<ViewMode>("grid");
  const [viewer, setViewer] = useState(false);
  const [viewerExpanded, setViewerExpanded] = useState(false);
  const [focus, setFocus] = useState<CellPos | null>(null);
  const [selection, setSelection] = useState<SelectionRange | null>(null);
  const [exporting, setExporting] = useState(false);
  const names = useMemo(() => columns.map((c) => c.name), [columns]);
  const [layout, setLayout] = useGridLayout(layoutKey, names);
  // Hidden columns are left out of copying and exporting the rows shown (task 11.3).
  const shown = useMemo(() => displayColumns(names, layout), [names, layout]);
  const owner = useId();
  useEffect(
    () => () => {
      useSelectionSummary.getState().clear(owner);
    },
    [owner],
  );
  /** The viewer was opened to edit (JSON, XML, long text). */
  const [editingLong, setEditingLong] = useState(false);
  const gridEdit: GridEditing | undefined = edit && {
    ...edit,
    onEditLong: (cell) => {
      setFocus(cell);
      setEditingLong(true);
      setViewer(true);
    },
  };
  const json = useMemo(
    () =>
      mode === "json"
        ? rowsToJson(
            columns.map((c) => c.name),
            rows,
          )
        : "",
    [mode, columns, rows],
  );
  const focusedValue = focus ? rows[focus.row]?.[focus.col] : undefined;
  const focusedColumn = focus ? columns[focus.col] : undefined;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800 px-2 py-1 text-xs">
        <div
          role="radiogroup"
          aria-label="Show as"
          className="flex overflow-hidden rounded border border-zinc-700"
        >
          {(["grid", "json"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={mode === option}
              className={`px-2 py-0.5 ${mode === option ? "bg-zinc-700 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
              onClick={() => {
                setMode(option);
              }}
            >
              {option === "grid" ? "Grid" : "JSON"}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={viewer}
          className={`rounded px-2 py-0.5 ${viewer ? "bg-zinc-700 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
          onClick={() => {
            setViewer((open) => !open);
          }}
        >
          Cell viewer
        </button>
        {exportSource && (
          <>
            <CopyAs
              sessionId={exportSource.sessionId}
              columns={exportSource.columns}
              rows={rows}
              selection={selection}
              shownColumns={shown}
              updateKey={exportSource.updateKey}
              insertTable={
                exportSource.table?.table ??
                exportSource.target ?? {
                  namespace: { catalog: null, schema: null },
                  name: exportSource.name,
                }
              }
            />
            <button
              type="button"
              className="rounded px-2 py-0.5 text-zinc-400 hover:text-zinc-200"
              onClick={() => {
                setExporting(true);
              }}
            >
              Export…
            </button>
          </>
        )}
        {mode === "grid" && (
          <>
            <ColumnPicker names={names} layout={layout} onLayoutChange={setLayout} />
            {layout !== EMPTY_LAYOUT && (
              <button
                type="button"
                className="rounded px-2 py-0.5 text-zinc-400 hover:text-zinc-200"
                title="Show every column in its own place and width"
                onClick={() => {
                  setLayout(EMPTY_LAYOUT);
                }}
              >
                Reset layout
              </button>
            )}
          </>
        )}
        {toolbar}
      </div>
      {exporting && exportSource && (
        <ExportDialog
          sessionId={exportSource.sessionId}
          name={exportSource.name}
          columns={shown.flatMap((i) => exportSource.columns[i] ?? [])}
          rows={rows.map((row) => shown.map((i) => row[i] ?? { t: "null" as const }))}
          hiddenColumns={exportSource.columns.length - shown.length}
          table={exportSource.table}
          onClose={() => {
            setExporting(false);
          }}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {mode === "grid" ? (
            <DataGrid
              columns={columns}
              rows={rows}
              rowOffset={rowOffset}
              sort={sort}
              onSort={onSort}
              onFollow={onFollow}
              resetKey={resetKey}
              layout={layout}
              onLayoutChange={setLayout}
              cellMenu={cellMenu}
              // The status bar shows the selection's count and figures (tasks 11.4, 11.11).
              onSelectionSummary={(summary) => {
                useSelectionSummary
                  .getState()
                  .show(owner, summary ? describeSummary(summary) : null);
              }}
              onSelectionChange={(range) => {
                setSelection(range);
                onSelectionChange?.(range);
              }}
              edit={gridEdit}
              onFocusCell={(cell) => {
                setFocus(cell);
                setEditingLong(false);
                onFocusCell?.(cell);
              }}
              onActivate={(cell) => {
                setFocus(cell);
                setViewer(true);
              }}
            />
          ) : (
            <div className="flex h-full flex-col">
              <p className="px-2 py-1 text-[11px] text-zinc-500">
                Integers beyond ±2^53 and decimals a JavaScript number cannot hold exactly are
                strings; binary values are base64; values cut short in the grid are cut short here
                too.
              </p>
              <div className="min-h-0 flex-1">
                <ReadOnlyCode text={json} label="Rows as JSON" language="json" />
              </div>
            </div>
          )}
        </div>
        {viewer &&
          (focus && focusedValue && focusedColumn ? (
            <CellViewer
              key={`${focus.row}:${focus.col}:${String(editingLong)}`}
              edit={
                edit &&
                edit.kind(focus) !== "none" &&
                edit.kind(focus) !== "binary" &&
                !edit.mark(focus.row).deleted
                  ? {
                      initialText: edit.initialText(focus),
                      parse: (text) => edit.parse(focus, text),
                      onSave: (value) => {
                        edit.onCommit(focus, value);
                        setEditingLong(false);
                      },
                      start: editingLong,
                    }
                  : undefined
              }
              column={focusedColumn}
              value={focusedValue}
              expanded={viewerExpanded}
              onExpandedChange={setViewerExpanded}
              loadFull={loadFull?.(focus) ?? null}
              noFullReason={noFullReason}
              onClose={() => {
                setViewer(false);
              }}
            />
          ) : (
            <aside
              aria-label="Cell viewer"
              className="w-96 shrink-0 border-l border-zinc-800 p-3 text-xs text-zinc-500"
            >
              Select a cell to see its whole value.
            </aside>
          ))}
      </div>
    </div>
  );
}
