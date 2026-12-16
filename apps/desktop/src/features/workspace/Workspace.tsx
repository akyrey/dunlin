import { useEffect, useState } from "react";

import { ConfirmDialog, toast } from "@roost/ui";
import type { ConnectionProfile, SessionInfo } from "../../ipc";
import { EditorPane } from "../editor/EditorPane";
import { useCompletion } from "../editor/completionStore";
import { useEditor } from "../editor/editorStore";
import { loadTabs } from "../editor/persistence";
import { TableData } from "../data/TableData";
import { useEdits } from "../edit/editStore";
import { useSchemaEdits } from "../schema/schemaEditStore";
import { ServerSessionsDialog } from "../serverSessions/ServerSessionsDialog";
import { useServerSessions } from "../serverSessions/serverSessionsStore";
import { QueryStatsDialog } from "../stats/QueryStatsDialog";
import { useQueryStats } from "../stats/queryStatsStore";
import { TableDetails } from "../schema/TableDetails";
import { useSessions } from "../sessions/sessionsStore";
import { matchShortcut } from "../shortcuts/registry";
import { KeyView } from "../keys/KeyView";
import type { KeySessionInfo } from "../keys/KeyBrowser";
import { KeysView } from "../keys/KeysView";
import { TabStrip } from "./TabStrip";
import { useOpenTabs } from "../tabs/openTabsStore";
import { type View, useWorkspace, workspaceOf } from "./workspaceStore";

type Props = { session: SessionInfo; profile: ConnectionProfile | null };

/** Opens the session's saved tabs, or one empty tab, the first time it is shown. */
function useInitialTabs(session: SessionInfo) {
  useEffect(() => {
    const { sessionId, connectionId } = session;
    if (workspaceOf(useWorkspace.getState(), sessionId).views.length > 0) return;
    const saved = loadTabs(connectionId);
    const { openTab } = useEditor.getState();
    // A key-value store opens on its keys, with the console tabs behind them (D-048).
    if (session.capabilities.keyValue) useWorkspace.getState().openKeys(sessionId);
    if (saved.length === 0) openTab(sessionId);
    for (const tab of saved) openTab(sessionId, tab);
    const first = workspaceOf(useWorkspace.getState(), sessionId).views[0];
    if (first) useWorkspace.getState().activate(sessionId, first.key);
    // Key-value stores complete command names, not a schema.
    if (!session.capabilities.keyValue) void useCompletion.getState().load(session);
  }, [session]);
}

/** The main area for one session: editor tabs and table detail tabs. */
export function Workspace({ session, profile }: Props) {
  const { sessionId } = session;
  const workspace = useWorkspace((state) => workspaceOf(state, sessionId));
  const tabs = useEditor((state) => state.tabs);
  const [closing, setClosing] = useState<string | null>(null);
  /** A data view with unapplied edits waiting for "discard and close". */
  const [discarding, setDiscarding] = useState<string | null>(null);
  useInitialTabs(session);
  const unreachable = useSessions((s) => s.unreachable[sessionId] === true);
  const queryStatsOpen = useQueryStats((s) => s.openFor === sessionId);
  const serverSessionsOpen = useServerSessions((s) => s.openFor === sessionId);

  const keySession: KeySessionInfo = {
    connectionId: session.connectionId,
    sessionId,
    label: profile?.name ?? "this connection",
    driver: session.driver,
    color: profile?.color ?? null,
    readOnly: session.readOnly,
  };
  const keysOpen = workspace.views.some((v) => v.kind === "keys");

  const active = workspace.views.find((v) => v.key === workspace.active) ?? null;

  /** Whether closing `view` would ask first: unapplied edits, a running statement or an open
   * transaction. */
  const needsConfirmation = (view: View) => {
    if (useEdits.getState().pending[view.key]) return true;
    return view.kind === "editor" && (tabs[view.key]?.running || tabs[view.key]?.transaction.open);
  };

  /** Closes every other unpinned tab; those that would ask first stay open (task 11.23). */
  const closeOthers = (keep: View) => {
    const others = workspace.views.filter((v) => v.key !== keep.key && !tabs[v.key]?.pinned);
    const kept = others.filter(needsConfirmation);
    for (const view of others) if (!kept.includes(view)) requestClose(view);
    useWorkspace.getState().activate(sessionId, keep.key);
    if (kept.length > 0) {
      const plural = kept.length === 1 ? "tab stays" : "tabs stay";
      toast.info(
        `${kept.length} ${plural} open: unapplied edits, a running statement or an open transaction`,
      );
    }
  };

  const requestClose = (view: View) => {
    const editable = view.kind === "data" || view.kind === "editor" || view.kind === "table";
    if (editable && useEdits.getState().pending[view.key]) {
      setDiscarding(view.key);
      return;
    }
    if (view.kind !== "editor") {
      useWorkspace.getState().close(sessionId, view.key);
      return;
    }
    if (tabs[view.key]?.running || tabs[view.key]?.transaction.open) setClosing(view.key);
    else void useEditor.getState().closeTab(view.key);
  };

  // A close asked for from the open tabs list runs here, through the tab strip's path.
  const closeRequest = useOpenTabs((s) => s.closeRequest);
  useEffect(() => {
    if (closeRequest?.sessionId !== sessionId) return;
    useOpenTabs.getState().takeClose();
    const view = workspace.views.find((v) => v.key === closeRequest.key);
    if (view) requestClose(view);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut = matchShortcut(event);
      // The palette, settings and the shortcut list are the app's (App.tsx).
      if (
        !shortcut ||
        shortcut === "palette" ||
        shortcut === "settings" ||
        shortcut === "shortcuts" ||
        // Moving between connections is the app's too (task 11.27).
        shortcut === "focus-connection" ||
        shortcut === "next-connection" ||
        shortcut === "previous-connection"
      )
        return;
      event.preventDefault();
      const { views, active: current } = workspaceOf(useWorkspace.getState(), sessionId);
      const view = views.find((v) => v.key === current);
      switch (shortcut) {
        case "new-tab":
          useEditor.getState().openTab(sessionId);
          return;
        case "close-tab":
          // A pinned tab closes only after it is unpinned.
          if (view && !tabs[view.key]?.pinned) requestClose(view);
          return;
        case "next-tab":
          useWorkspace.getState().cycle(sessionId, 1);
          return;
        case "previous-tab":
          useWorkspace.getState().cycle(sessionId, -1);
          return;
        case "open-tabs":
          useOpenTabs.getState().toggle();
          return;
        case "focus-results":
          document.querySelector<HTMLElement>("[data-results]")?.focus();
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  });

  return (
    <div className="flex h-full flex-col">
      {unreachable && (
        <p
          role="alert"
          className="border-b border-amber-900 bg-amber-950/60 px-3 py-1 text-xs text-amber-300"
        >
          The server is not answering. Dunlin reconnects by itself when it is back; statements are
          never re-run.
        </p>
      )}
      <TabStrip
        sessionId={sessionId}
        views={workspace.views}
        active={workspace.active}
        tabs={tabs}
        color={profile?.color ?? null}
        onClose={requestClose}
        onCloseOthers={closeOthers}
      />
      {session.capabilities.keyValue && !keysOpen && (
        <div className="flex shrink-0 justify-end border-b border-zinc-800 px-3 py-1">
          <button
            type="button"
            className="text-sm text-sky-400 hover:text-sky-300"
            onClick={() => {
              useWorkspace.getState().openKeys(sessionId);
            }}
          >
            Browse keys
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        {active?.kind === "table" && (
          <TableDetails
            key={`${sessionId}:${active.key}`}
            sessionId={sessionId}
            table={active.table}
            onOpenTable={(table) => {
              useWorkspace.getState().openTable(sessionId, table);
            }}
            viewKey={active.key}
            editable={!session.readOnly && session.capabilities.schemaEditing}
            statistics={session.capabilities.tableStats}
            connection={{
              name: profile?.name ?? "this connection",
              color: profile?.color ?? null,
            }}
          />
        )}
        {active?.kind === "key" && (
          <KeyView
            key={`${sessionId}:${active.key}`}
            sessionId={sessionId}
            id={active.id}
            name={active.name}
            readOnly={session.readOnly}
          />
        )}
        {active?.kind === "editor" && (
          <EditorPane key={active.key} tabId={active.key} session={session} profile={profile} />
        )}
        {/* The Keys view stays mounted while hidden, so its folders and selection survive tab switches;
            the scan is kept in the keys store and survives connection switches too. */}
        {workspace.views.map((view) =>
          view.kind === "keys" ? (
            <div key={view.key} className="h-full" hidden={view.key !== workspace.active}>
              <KeysView session={keySession} />
            </div>
          ) : null,
        )}
        {/* Data views stay mounted while hidden, so their page, filter and connection survive
            switching tabs. */}
        {workspace.views.map((view) =>
          view.kind === "data" ? (
            <div key={view.key} className="h-full" hidden={view.key !== workspace.active}>
              <TableData
                sessionId={sessionId}
                connectionId={session.connectionId}
                driver={session.driver}
                table={view.table}
                match={view.match}
                onFollow={(table, match) => {
                  useWorkspace.getState().openData(sessionId, table, match);
                }}
                viewKey={view.key}
                readOnly={session.readOnly}
                profile={{
                  name: profile?.name ?? "this connection",
                  color: profile?.color ?? null,
                  alwaysPreview: profile?.alwaysPreview ?? false,
                }}
              />
            </div>
          ) : null,
        )}
        {!active && <p className="p-6 text-sm text-zinc-500">Open a new tab with ⌘T.</p>}
      </div>
      {queryStatsOpen && (
        <QueryStatsDialog
          sessionId={sessionId}
          onClose={() => {
            useQueryStats.getState().close();
          }}
        />
      )}
      {serverSessionsOpen && (
        <ServerSessionsDialog
          sessionId={sessionId}
          readOnly={session.readOnly}
          onClose={() => {
            useServerSessions.getState().close();
          }}
        />
      )}
      {discarding && (
        <ConfirmDialog
          title="Discard unapplied changes?"
          message="This tab has edits that were not applied. Closing it discards them; nothing was written to the database."
          confirmLabel="Discard and close"
          onConfirm={() => {
            useSchemaEdits.getState().clear(discarding, sessionId);
            if (tabs[discarding]) void useEditor.getState().closeTab(discarding);
            else useWorkspace.getState().close(sessionId, discarding);
            setDiscarding(null);
          }}
          onCancel={() => {
            setDiscarding(null);
          }}
        />
      )}
      {closing && (
        <ConfirmDialog
          title={tabs[closing]?.running ? "Close a running tab?" : "Roll back and close?"}
          message={
            tabs[closing]?.running
              ? "A statement is running in this tab. Closing it cancels the statement and closes the tab's connection."
              : "This tab has an open transaction. Closing it rolls the transaction back; nothing in it is kept."
          }
          confirmLabel="Close tab"
          onConfirm={() => {
            const tabId = closing;
            setClosing(null);
            void useEditor
              .getState()
              .cancel(tabId)
              .finally(() => useEditor.getState().closeTab(tabId));
          }}
          onCancel={() => {
            setClosing(null);
          }}
        />
      )}
    </div>
  );
}
