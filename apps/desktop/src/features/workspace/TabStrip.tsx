import { ContextMenu } from "@roost/ui";
import { useState } from "react";

import type { EditorTab } from "../editor/editorStore";
import { useEditor } from "../editor/editorStore";
import { shortcutLabel } from "../shortcuts/registry";
import { OpenTabsButton } from "../tabs/OpenTabsButton";
import { type View, useWorkspace } from "./workspaceStore";

type Props = {
  sessionId: string;
  views: View[];
  active: string | null;
  tabs: Record<string, EditorTab>;
  /** The connection's colour tag, shown on every tab (FR-6.3). */
  color: string | null;
  onClose: (view: View) => void;
  /** Closes every other unpinned tab of the session. */
  onCloseOthers: (view: View) => void;
};

type Menu = { view: View; x: number; y: number };

const DRAG_TYPE = "application/x-dunlin-tab";
const MIDDLE_BUTTON = 1;

/** Editor and table tabs: select, close, rename (double-click), reorder (drag), new. */
export function TabStrip({ sessionId, views, active, tabs, color, onClose, onCloseOthers }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const pinned = (view: View) => view.kind === "editor" && tabs[view.key]?.pinned === true;
  const pinnedCount = views.filter(pinned).length;
  /** Pinned tabs stay leftmost: a drop lands inside its own group. */
  const dropIndex = (key: string, index: number) => {
    const dragged = views.find((v) => v.key === key);
    if (!dragged) return index;
    return pinned(dragged) ? Math.min(index, pinnedCount - 1) : Math.max(index, pinnedCount);
  };
  const label = (view: View) =>
    view.kind === "editor"
      ? (tabs[view.key]?.title ?? "")
      : view.kind === "key"
        ? view.name
        : view.kind === "keys"
          ? "Keys"
          : view.table.name;

  return (
    <div className="flex shrink-0 items-stretch border-b border-zinc-800 bg-zinc-900">
      <div role="tablist" aria-label="Open tabs" className="flex min-w-0 overflow-x-auto">
        {views.map((view, index) => (
          <div
            key={view.key}
            draggable
            onMouseDown={(e) => {
              // Stops the platform starting autoscroll (or a paste) on middle-click.
              // The rename field keeps its own middle-click (a paste on Linux).
              if (e.button === MIDDLE_BUTTON && renaming !== view.key) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button !== MIDDLE_BUTTON || renaming === view.key) return;
              e.preventDefault();
              if (!pinned(view)) onClose(view);
            }}
            onContextMenu={(e) => {
              if (renaming === view.key) return;
              e.preventDefault();
              setMenu({ view, x: e.clientX, y: e.clientY });
            }}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_TYPE, view.key);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
            }}
            onDrop={(e) => {
              const key = e.dataTransfer.getData(DRAG_TYPE);
              if (key) useWorkspace.getState().move(sessionId, key, dropIndex(key, index));
            }}
            className={`flex items-center border-r border-zinc-800 text-sm ${view.key === active ? "bg-zinc-950 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
            style={
              view.kind === "editor"
                ? { boxShadow: `inset 0 2px 0 ${color ?? "transparent"}` }
                : undefined
            }
          >
            {renaming === view.key ? (
              <input
                aria-label="Tab name"
                autoFocus
                defaultValue={label(view)}
                className="mx-1 w-28 rounded bg-zinc-800 px-1 text-sm"
                onBlur={(e) => {
                  useEditor.getState().rename(view.key, e.target.value);
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(null);
                }}
              />
            ) : (
              <button
                type="button"
                role="tab"
                aria-selected={view.key === active}
                className="max-w-48 truncate px-3 py-1.5"
                title={
                  view.kind === "editor" ? "Double-click to rename; drag to reorder" : undefined
                }
                onClick={() => {
                  useWorkspace.getState().activate(sessionId, view.key);
                }}
                onDoubleClick={() => {
                  if (view.kind === "editor") setRenaming(view.key);
                }}
              >
                {view.kind === "table" && <span className="mr-1 text-zinc-500">ⓘ</span>}
                {view.kind === "data" && <span className="mr-1 text-zinc-500">▦</span>}
                {(view.kind === "key" || view.kind === "keys") && (
                  <span className="mr-1 text-zinc-500">⚿</span>
                )}
                {label(view)}
                {view.kind === "editor" && tabs[view.key]?.running && (
                  <span aria-label="running" className="ml-1 text-sky-400">
                    ●
                  </span>
                )}
              </button>
            )}
            {pinned(view) ? (
              <button
                type="button"
                aria-label={`Unpin ${label(view)}`}
                title="Pinned: click to unpin"
                className="pr-2 text-xs text-zinc-400 hover:text-zinc-100"
                onClick={() => {
                  useEditor.getState().setPinned(view.key, false);
                }}
              >
                <PinIcon />
              </button>
            ) : (
              <button
                type="button"
                aria-label={`Close ${label(view)}`}
                className="pr-2 text-xs text-zinc-500 hover:text-zinc-100"
                onClick={() => {
                  onClose(view);
                }}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      {menu && (
        <ContextMenu
          label={`Actions for ${label(menu.view)}`}
          x={menu.x}
          y={menu.y}
          items={[
            ...(menu.view.kind === "editor"
              ? [
                  {
                    label: pinned(menu.view) ? "Unpin tab" : "Pin tab",
                    onSelect: () => {
                      useEditor.getState().setPinned(menu.view.key, !pinned(menu.view));
                    },
                  },
                ]
              : []),
            {
              label: "Close others",
              onSelect: () => {
                onCloseOthers(menu.view);
              },
            },
          ]}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
      <button
        type="button"
        aria-label="New tab"
        title={`New tab (${shortcutLabel("new-tab")})`}
        className="px-3 text-zinc-400 hover:text-zinc-100"
        onClick={() => {
          useEditor.getState().openTab(sessionId);
        }}
      >
        +
      </button>
      <span className="flex-1" />
      <OpenTabsButton sessionId={sessionId} />
    </div>
  );
}

function PinIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3" fill="currentColor">
      <path d="M10.5 1.5 14.5 5.5 12.6 6.2 9.8 9 10 12.5 8.9 13.6 6 10.7 2.7 14 2 13.3 5.3 10 2.4 7.1 3.5 6 7 6.2 9.8 3.4Z" />
    </svg>
  );
}
