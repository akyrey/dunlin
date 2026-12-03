import { useEffect, useState } from "react";

import { toast } from "@roost/ui";
import type { DriverKind } from "../../ipc";
import { ConnectionMark } from "../connections/ConnectionMark";
import { useWorkspace } from "../workspace/workspaceStore";
import { KeyTreeList } from "./KeyTreeList";
import { listOf, useKeys } from "./keysStore";
import { NewKeyDialog } from "./NewKeyDialog";

export type KeySessionInfo = {
  connectionId: string;
  sessionId: string;
  label: string;
  driver: DriverKind;
  color: string | null;
  readOnly?: boolean;
};

type KeyBrowserProps = {
  session: KeySessionInfo;
  /** The key shown in the detail pane. */
  selectedId: string | null;
  onSelect: (id: string, name: string) => void;
};

/** The key list of one key-value session: pattern scan, tree, New key and Load more (D-032). */
export function KeyBrowser({ session, selectedId, onSelect }: KeyBrowserProps) {
  const { sessionId, label } = session;
  const list = useKeys((s) => listOf(s, sessionId));
  const [pattern, setPattern] = useState(list.pattern);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    // Shown again (another connection was in front, or the view was reopened): keep the scan.
    if (sessionId in useKeys.getState().lists) return;
    void useKeys.getState().search(sessionId, "*");
  }, [sessionId]);
  return (
    <section aria-label={`Keys of ${label}`} className="flex h-full min-h-0 flex-col">
      <form
        className="flex items-center gap-2 px-3 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          void useKeys.getState().search(sessionId, pattern);
        }}
      >
        <input
          className="input min-w-0 flex-1 py-1 font-mono text-sm"
          aria-label="Key pattern"
          placeholder="user:*"
          value={pattern}
          onChange={(e) => {
            setPattern(e.target.value);
          }}
        />
        <button type="submit" className="text-sm text-zinc-400 hover:text-zinc-100">
          Scan
        </button>
      </form>
      <div className="flex items-center gap-2 px-3 pb-1">
        <ConnectionMark driver={session.driver} color={session.color} />
        <p className="flex-1 truncate text-xs uppercase tracking-wide text-zinc-500">{label}</p>
        {!session.readOnly && (
          <button
            type="button"
            className="text-sm text-zinc-400 hover:text-zinc-100"
            onClick={() => {
              setCreating(true);
            }}
          >
            New key
          </button>
        )}
      </div>
      {creating && (
        <NewKeyDialog
          sessionId={sessionId}
          onClose={() => {
            setCreating(false);
          }}
          onCreated={(id, name) => {
            setCreating(false);
            toast.success(`Created ${name}`);
            void useKeys.getState().search(sessionId, list.pattern);
            onSelect(id, name);
          }}
        />
      )}
      {list.error && (
        <p role="alert" className="px-3 py-1 text-sm text-rose-300">
          {list.error.message}
        </p>
      )}
      <ul aria-label="Keys" className="min-h-0 flex-1 overflow-auto">
        <KeyTreeList
          keys={list.keys}
          selectedId={selectedId}
          onOpen={({ key }) => {
            onSelect(key.id, key.name);
          }}
          onOpenInTab={({ key }) => {
            useWorkspace.getState().openKey(sessionId, key.id, key.name);
          }}
        />
        {!list.loading && list.keys.length === 0 && !list.error && (
          <li className="px-3 py-1 text-sm text-zinc-500">No keys match {list.pattern}.</li>
        )}
      </ul>
      {(list.cursor !== null || list.loading) && (
        <button
          type="button"
          disabled={list.loading}
          className="px-3 py-2 text-left text-sm text-sky-400 hover:text-sky-300 disabled:text-zinc-500"
          onClick={() => void useKeys.getState().more(sessionId)}
        >
          {list.loading ? "Scanning…" : `Load more (${list.keys.length} so far)`}
        </button>
      )}
    </section>
  );
}
