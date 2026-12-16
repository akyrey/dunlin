/** The tab strip's count of every open tab, opening the list of them (task 11.28). */
import { useConnections } from "../connections/connectionsStore";
import { useEditor } from "../editor/editorStore";
import { useSavedQueries } from "../saved/savedQueriesStore";
import { useSessions } from "../sessions/sessionsStore";
import { shortcutLabel } from "../shortcuts/registry";
import { useWorkspace, workspaceOf } from "../workspace/workspaceStore";
import { OpenTabsList } from "./OpenTabsList";
import { useOpenTabs } from "./openTabsStore";
import { openTabRows, parseRowId, rowId } from "./rows";

/** The connection whose session is `sessionId`. */
function connectionOf(sessionId: string): string | null {
  const entry = Object.entries(useSessions.getState().sessions).find(
    ([, s]) => s.sessionId === sessionId,
  );
  return entry?.[0] ?? null;
}

function pick(id: string) {
  const target = parseRowId(id);
  const connectionId = target && connectionOf(target.sessionId);
  if (!target || !connectionId) return;
  useSessions.getState().activate(connectionId);
  useWorkspace.getState().activate(target.sessionId, target.key);
  useOpenTabs.getState().hide();
}

function close(id: string) {
  const target = parseRowId(id);
  const connectionId = target && connectionOf(target.sessionId);
  if (!target || !connectionId) return;
  // The workspace closes it, so anything that would ask first still asks.
  useSessions.getState().activate(connectionId);
  useOpenTabs.getState().requestClose(target);
}

export function OpenTabsButton({ sessionId }: { sessionId: string }) {
  const showing = useOpenTabs((s) => s.showing);
  const profiles = useConnections((s) => s.profiles);
  const sessions = useSessions((s) => s.sessions);
  const activeConnectionId = useSessions((s) => s.activeConnectionId);
  const workspaces = useWorkspace((s) => s.workspaces);
  const tabs = useEditor((s) => s.tabs);
  const savedQueries = useSavedQueries((s) => s.queries);
  const rows = openTabRows({
    profiles,
    sessions,
    activeConnectionId,
    workspaces,
    tabs,
    savedQueries,
  });
  const active = workspaceOf({ workspaces }, sessionId).active;

  return (
    <div className="relative flex">
      <button
        type="button"
        aria-label={`Open tabs: ${rows.length}`}
        aria-expanded={showing}
        title={`Find an open tab (${shortcutLabel("open-tabs")})`}
        className="px-2 text-xs tabular-nums text-zinc-400 hover:text-zinc-100"
        onMouseDown={(e) => {
          // The list closes itself on an outside mousedown; this button toggles it instead.
          e.stopPropagation();
        }}
        onClick={() => {
          useOpenTabs.getState().toggle();
        }}
      >
        {rows.length}
      </button>
      {showing && (
        <OpenTabsList
          rows={rows}
          activeId={active ? rowId(sessionId, active) : null}
          onPick={pick}
          onClose={close}
          onDismiss={() => {
            useOpenTabs.getState().hide();
          }}
        />
      )}
    </div>
  );
}
