/** The open tabs list's rows: every view of every open session, grouped by connection with the
 * active connection first (task 11.28). Pure. */
import type { ConnectionProfile, SavedQuery, SessionInfo, TableRef } from "../../ipc";
import type { EditorTab } from "../editor/editorStore";
import type { View, Workspace } from "../workspace/workspaceStore";
import type { OpenTabRow } from "./OpenTabsList";

export type RowSource = {
  profiles: readonly ConnectionProfile[];
  /** By connection id, in opening order. */
  sessions: Readonly<Record<string, SessionInfo>>;
  activeConnectionId: string | null;
  workspaces: Readonly<Record<string, Workspace>>;
  tabs: Readonly<Record<string, EditorTab>>;
  savedQueries: readonly SavedQuery[];
};

/** A row id: the session and the view key, which is only unique within a session. */
export const rowId = (sessionId: string, key: string): string => JSON.stringify([sessionId, key]);

export function parseRowId(id: string): { sessionId: string; key: string } | null {
  try {
    const parsed: unknown = JSON.parse(id);
    if (!Array.isArray(parsed) || typeof parsed[0] !== "string" || typeof parsed[1] !== "string")
      return null;
    return { sessionId: parsed[0], key: parsed[1] };
  } catch {
    return null;
  }
}

const qualified = (table: TableRef): string =>
  [table.namespace.catalog, table.namespace.schema, table.name].filter(Boolean).join(".");

/** An editor tab is unsaved when it belongs to a saved query whose SQL it no longer matches. */
function isDirty(tab: EditorTab | undefined, savedQueries: readonly SavedQuery[]): boolean {
  if (!tab?.savedQueryId) return false;
  const saved = savedQueries.find((q) => q.id === tab.savedQueryId);
  return saved !== undefined && saved.sql !== tab.text;
}

function describe(view: View, source: RowSource): Omit<OpenTabRow, "id" | "group"> {
  switch (view.kind) {
    case "editor": {
      const tab = source.tabs[view.key];
      return {
        title: tab?.title ?? "Query",
        marker: "query",
        dirty: isDirty(tab, source.savedQueries),
      };
    }
    case "table":
      return { title: view.table.name, marker: "table", detail: qualified(view.table) };
    case "data":
      return { title: view.table.name, marker: "data", detail: qualified(view.table) };
    case "key":
      return { title: view.name, marker: "key" };
    case "keys":
      return { title: "Keys", marker: "keys" };
  }
}

export function openTabRows(source: RowSource): OpenTabRow[] {
  const ids = Object.keys(source.sessions);
  const active = source.activeConnectionId;
  const ordered =
    active && ids.includes(active) ? [active, ...ids.filter((i) => i !== active)] : ids;
  return ordered.flatMap((connectionId) => {
    const session = source.sessions[connectionId];
    if (!session) return [];
    const profile = source.profiles.find((p) => p.id === connectionId);
    const group = {
      id: connectionId,
      label: profile?.name ?? "Connection",
      color: profile?.color ?? null,
    };
    const views = source.workspaces[session.sessionId]?.views ?? [];
    return views.map((view) => ({
      id: rowId(session.sessionId, view.key),
      group,
      ...describe(view, source),
    }));
  });
}
