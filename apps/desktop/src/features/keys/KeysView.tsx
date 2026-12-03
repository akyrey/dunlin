import { useState } from "react";

import { useWorkspace } from "../workspace/workspaceStore";
import { KeyBrowser, type KeySessionInfo } from "./KeyBrowser";
import { KeyView } from "./KeyView";

type Selected = { id: string; name: string };

/** The Keys tab of a key-value session: the key list on the left, the selected key beside it.
 * A double-click on a key, or Open in tab, gives the key a tab of its own (D-048). */
export function KeysView({ session }: { session: KeySessionInfo }) {
  const { sessionId } = session;
  const [selected, setSelected] = useState<Selected | null>(null);
  return (
    <div className="flex h-full min-h-0">
      <div className="h-full w-2/5 min-w-72 max-w-xl shrink-0 border-r border-zinc-800">
        <KeyBrowser
          session={session}
          selectedId={selected?.id ?? null}
          onSelect={(id, name) => {
            setSelected({ id, name });
          }}
        />
      </div>
      <div className="h-full min-h-0 min-w-0 flex-1 overflow-auto">
        {selected ? (
          <KeyView
            key={`${sessionId}:${selected.id}`}
            sessionId={sessionId}
            id={selected.id}
            name={selected.name}
            readOnly={session.readOnly}
            onKeyChanged={setSelected}
            onOpenInTab={() => {
              useWorkspace.getState().openKey(sessionId, selected.id, selected.name);
            }}
          />
        ) : (
          <p className="p-6 text-sm text-zinc-500">Select a key to see its value.</p>
        )}
      </div>
    </div>
  );
}
