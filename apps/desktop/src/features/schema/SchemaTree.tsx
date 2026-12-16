import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ContextMenu, NO_TEXT_SUBSTITUTION } from "@roost/ui";

import { type AppError, type DriverKind, type NamespaceRef, toAppError } from "../../ipc";
import { ConnectionMark } from "../connections/ConnectionMark";
import { type ObjectAction, OBJECT_ACTIONS, runObjectAction } from "./actions";
import { usePins } from "./pinsStore";
import { SESSION_KEY, type SessionTree, useSchema } from "./schemaStore";
import { tableKey } from "../workspace/workspaceStore";
import { type TreeRow, visibleRows } from "./tree";

const ROW_HEIGHT = 24;
const INDENT = 12;
const OVERSCAN = 20;

export type TreeSessionInfo = {
  connectionId: string;
  sessionId: string;
  label: string;
  driver: DriverKind;
  color: string | null;
};

type ObjectRow = Extract<TreeRow, { kind: "object" }>;
type Point = { x: number; y: number };
type Menu =
  | ({ kind: "object"; row: ObjectRow } & Point)
  | ({ kind: "refresh"; label: string; sessionId: string; namespace?: NamespaceRef } & Point);
type RefreshTarget = Extract<TreeRow, { kind: "session" | "namespace" }>;

const KIND_LABEL = { table: "table", view: "view", materialized_view: "materialized view" };

/** The schema browser: every open session, lazily loaded and virtualised (task 4.8). */
export function SchemaTree({ sessions }: { sessions: TreeSessionInfo[] }) {
  const { trees, filter, showSystem, setFilter, setShowSystem, toggle, refresh, refreshNamespace } =
    useSchema();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [actionError, setActionError] = useState<AppError | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => {
    setMenu(null);
  }, []);

  // A newly opened session starts expanded.
  useEffect(() => {
    for (const { sessionId } of sessions) {
      if (!useSchema.getState().trees[sessionId]) void toggle(sessionId, SESSION_KEY);
    }
  }, [sessions, toggle]);

  const pins = usePins((s) => s.pins);
  const pinnedOf = useCallback(
    (connectionId: string) =>
      new Set(pins[connectionId] ?? usePins.getState().pinsOf(connectionId)),
    [pins],
  );
  const rows = useMemo(
    () =>
      visibleRows(
        sessions.flatMap(({ sessionId, connectionId, label }) => {
          const tree = trees[sessionId];
          return tree ? [{ sessionId, label, tree, pinned: pinnedOf(connectionId) }] : [];
        }),
        { filter, showSystem },
      ),
    [sessions, trees, filter, showSystem, pinnedOf],
  );

  // A pin whose table is gone is dropped once its database's objects have loaded.
  useEffect(() => {
    for (const { sessionId, connectionId } of sessions) {
      const tree = trees[sessionId];
      if (tree) pruneMissing(connectionId, tree);
    }
  }, [sessions, trees]);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  });
  const sessionOf = (sessionId: string) => sessions.find((s) => s.sessionId === sessionId);
  const connectionOf = (sessionId: string) => sessionOf(sessionId)?.connectionId ?? "";

  const act = async (action: ObjectAction, row: ObjectRow) => {
    setMenu(null);
    setActionError(null);
    try {
      await runObjectAction(action, {
        connectionId: connectionOf(row.sessionId),
        sessionId: row.sessionId,
        table: { namespace: row.namespace, name: row.object.name },
      });
    } catch (caught) {
      setActionError(toAppError(caught));
    }
  };

  if (sessions.length === 0) return null;
  return (
    <section aria-label="Schema" className="flex min-h-0 flex-1 flex-col border-t border-zinc-800">
      <div className="flex items-center gap-2 px-3 py-1.5">
        <input
          className="input min-w-0 flex-1 py-0.5 text-xs"
          placeholder="Filter tables"
          aria-label="Filter tables"
          {...NO_TEXT_SUBSTITUTION}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
          }}
        />
        <button
          type="button"
          className="text-xs text-zinc-400 hover:text-zinc-100"
          onClick={() => {
            for (const { sessionId } of sessions) void refresh(sessionId);
          }}
        >
          Refresh
        </button>
      </div>
      <label className="flex items-center gap-2 px-3 pb-1 text-xs text-zinc-400">
        <input
          type="checkbox"
          checked={showSystem}
          onChange={(e) => {
            setShowSystem(e.target.checked);
          }}
        />
        Show system objects
      </label>
      {actionError && (
        <p role="alert" className="mx-3 mb-1 text-xs text-rose-300">
          {actionError.message}
        </p>
      )}
      <div
        ref={scrollRef}
        role="tree"
        aria-label="Schema tree"
        className="min-h-0 flex-1 overflow-auto"
      >
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const session = sessionOf(row.sessionId);
            return (
              <div
                key={row.key}
                data-session-row
                className="absolute left-0 right-0"
                style={{
                  top: item.start,
                  height: ROW_HEIGHT,
                  paddingLeft: 8 + row.depth * INDENT,
                  ...colourEdge(session?.color ?? null),
                }}
              >
                <Row
                  row={row}
                  session={session}
                  onToggle={(r) =>
                    void toggle(
                      r.sessionId,
                      nodeKey(r),
                      r.kind === "namespace" ? r.namespace : undefined,
                    )
                  }
                  onAction={(action, r) => void act(action, r)}
                  onMenu={(r, x, y) => {
                    setMenu({ kind: "object", row: r, x, y });
                  }}
                  onRefreshMenu={(r, x, y) => {
                    setMenu({
                      kind: "refresh",
                      label: r.label,
                      sessionId: r.sessionId,
                      namespace: r.kind === "namespace" ? r.namespace : undefined,
                      x,
                      y,
                    });
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
      {menu?.kind === "object" && (
        <ContextMenu
          label={`Actions for ${menu.row.object.name}`}
          x={menu.x}
          y={menu.y}
          items={[
            ...OBJECT_ACTIONS.map(({ action, label }) => ({
              label,
              onSelect: () => void act(action, menu.row),
            })),
            pinItem(connectionOf(menu.row.sessionId), menu.row, pinnedOf),
          ]}
          onClose={closeMenu}
        />
      )}
      {menu?.kind === "refresh" && (
        <ContextMenu
          label={`Actions for ${menu.label}`}
          x={menu.x}
          y={menu.y}
          items={[
            {
              label: "Refresh",
              onSelect: () => {
                if (menu.namespace) void refreshNamespace(menu.sessionId, menu.namespace);
                else void refresh(menu.sessionId);
              },
            },
          ]}
          onClose={closeMenu}
        />
      )}
    </section>
  );
}

/** "Pin" or "Unpin" for an object row (task 11.23). */
function pinItem(
  connectionId: string,
  row: ObjectRow,
  pinnedOf: (connectionId: string) => ReadonlySet<string>,
) {
  const table = { namespace: row.namespace, name: row.object.name };
  const pinned = pinnedOf(connectionId).has(tableKey(table));
  return {
    label: pinned ? "Unpin" : "Pin",
    onSelect: () => {
      usePins.getState().toggle(connectionId, table);
    },
  };
}

function pruneMissing(connectionId: string, tree: SessionTree) {
  for (const [key, load] of Object.entries(tree.objects)) {
    if (load.status !== "loaded") continue;
    const parsed: unknown = JSON.parse(key);
    if (!Array.isArray(parsed)) continue;
    const [catalog, schema] = parsed as [string | null, string | null];
    usePins.getState().prune(
      connectionId,
      { catalog, schema },
      load.data.map((o) => o.name),
    );
  }
}

/** A thin edge in the connection's colour, so a deep row still shows whose it is. */
function colourEdge(color: string | null) {
  return color ? { boxShadow: `inset 2px 0 0 ${color}` } : {};
}

/** The store's node key: row keys are `<sessionId>/<node key>`. */
function nodeKey(row: TreeRow): string {
  return row.key.slice(row.sessionId.length + 1);
}

type RowProps = {
  row: TreeRow;
  session: TreeSessionInfo | undefined;
  onToggle: (row: TreeRow) => void;
  onAction: (action: ObjectAction, row: ObjectRow) => void;
  onMenu: (row: ObjectRow, x: number, y: number) => void;
  onRefreshMenu: (row: RefreshTarget, x: number, y: number) => void;
};

function Row({ row, session, onToggle, onAction, onMenu, onRefreshMenu }: RowProps) {
  const level = row.depth + 1;
  switch (row.kind) {
    case "session":
    case "namespace":
    case "group":
      return (
        <div role="treeitem" aria-level={level} aria-expanded={row.expanded} aria-selected={false}>
          <button
            type="button"
            className="flex h-6 w-full items-center gap-1 truncate pr-2 text-left text-sm hover:bg-zinc-800/60"
            onClick={() => {
              onToggle(row);
            }}
            onContextMenu={(e) => {
              if (row.kind === "group") return;
              e.preventDefault();
              onRefreshMenu(row, e.clientX, e.clientY);
            }}
          >
            <span aria-hidden="true" className="w-3 text-zinc-500">
              {row.expanded ? "▾" : "▸"}
            </span>
            {row.kind === "session" && session && (
              <ConnectionMark driver={session.driver} color={session.color} />
            )}
            <span className={row.kind === "group" ? "text-xs text-zinc-400" : "truncate"}>
              {row.label}
            </span>
            {row.kind === "group" && <span className="text-xs text-zinc-600">{row.count}</span>}
          </button>
        </div>
      );
    case "object":
      return (
        <div
          role="treeitem"
          aria-level={level}
          aria-selected={false}
          className="group flex h-6 items-center pr-1 hover:bg-zinc-800/60"
          onContextMenu={(e) => {
            e.preventDefault();
            onMenu(row, e.clientX, e.clientY);
          }}
        >
          <button
            type="button"
            className="flex-1 truncate text-left text-sm"
            title={row.object.comment ?? `${row.object.name} (${KIND_LABEL[row.object.kind]})`}
            onClick={() => {
              onAction("data", row);
            }}
          >
            {row.object.name}
          </button>
          <button
            type="button"
            aria-label={`Actions for ${row.object.name}`}
            className="px-1 text-xs text-zinc-500 opacity-0 hover:text-zinc-100 focus:opacity-100 group-hover:opacity-100"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onMenu(row, rect.left, rect.bottom);
            }}
          >
            ⋯
          </button>
        </div>
      );
    case "loading":
      return (
        <p className="flex h-6 items-center">
          <span aria-hidden="true" className="h-2.5 w-28 animate-pulse rounded bg-zinc-800" />
          <span className="sr-only">Loading…</span>
        </p>
      );
    case "error":
      return (
        <p
          role="alert"
          className="h-6 truncate text-xs leading-6 text-rose-300"
          title={row.error.message}
        >
          {row.error.message}
        </p>
      );
    case "empty":
      return <p className="h-6 text-xs leading-6 text-zinc-500">{row.label}</p>;
  }
}
