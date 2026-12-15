import { ConfirmDialog } from "@roost/ui";
import { useState } from "react";

import { type Snippet, type SnippetDraft, toAppError } from "../../ipc";
import { useConnections } from "../connections/connectionsStore";
import { duplicateDraft, searchSnippets, snippetsFor } from "./model";
import { useSnippets } from "./snippetsStore";
import { SnippetDialog } from "./SnippetDialog";

type Props = { activeConnectionId: string | null };

const NEW_SNIPPET: SnippetDraft = {
  id: null,
  connectionId: null,
  name: "",
  prefix: "",
  body: "SELECT ${1:columns}\nFROM ${2:table}\nWHERE ${3:condition};",
};

const ACTION = "text-zinc-400 hover:text-zinc-100";

/** The sidebar's Snippets section, next to Saved queries (task 11.15). */
export function Snippets({ activeConnectionId }: Props) {
  const { snippets, error: loadError } = useSnippets();
  const profiles = useConnections((s) => s.profiles);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<SnippetDraft | null>(null);
  const [deleting, setDeleting] = useState<Snippet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = searchSnippets(snippetsFor(snippets, activeConnectionId), search);

  const nameOf = (id: string | null) => profiles.find((p) => p.id === id)?.name ?? null;
  const scopeFor = (draft: SnippetDraft) => {
    const id = draft.connectionId ?? activeConnectionId;
    const name = nameOf(id);
    return id && name ? { id, name } : null;
  };
  const duplicate = async (snippet: Snippet) => {
    setError(null);
    try {
      await useSnippets.getState().save(duplicateDraft(snippet));
    } catch (caught) {
      setError(toAppError(caught).message);
    }
  };

  return (
    <section aria-label="Snippets" className="border-t border-zinc-800 px-1 py-1">
      <div className="flex items-center gap-1 px-2">
        <h2 className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
          Snippets
        </h2>
        <button
          type="button"
          aria-label="New snippet"
          className={`text-xs ${ACTION}`}
          onClick={() => {
            setEditing({ ...NEW_SNIPPET, connectionId: activeConnectionId });
          }}
        >
          New
        </button>
      </div>
      {(error ?? loadError) && (
        <p role="alert" className="px-2 text-xs text-rose-300">
          {error ?? loadError?.message}
        </p>
      )}
      {snippets.length > 0 && (
        <input
          aria-label="Search snippets"
          placeholder="Search"
          className="input mx-2 my-1 w-[calc(100%-1rem)] py-0 text-xs"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
      )}
      {shown.length === 0 && (
        <p className="px-2 py-1 text-xs text-zinc-500">
          {search ? "No snippet matches." : "Type a snippet's prefix in the editor to insert it."}
        </p>
      )}
      <ul className="max-h-48 overflow-auto">
        {shown.map((snippet) => (
          <li
            key={snippet.id}
            className="group flex items-center gap-1 px-2 py-0.5 text-sm hover:bg-zinc-800/60"
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-baseline gap-2 truncate text-left"
              title={snippet.body}
              aria-label={`Edit ${snippet.name} (${snippet.prefix})`}
              onClick={() => {
                setEditing(snippet);
              }}
            >
              <code className="text-xs text-sky-300">{snippet.prefix}</code>
              <span className="truncate">{snippet.name}</span>
              {snippet.connectionId === null && (
                <span className="text-[10px] text-zinc-500">all</span>
              )}
            </button>
            <span className="hidden gap-1 text-xs group-hover:flex group-focus-within:flex">
              <button
                type="button"
                aria-label={`Duplicate ${snippet.name}`}
                className={ACTION}
                onClick={() => void duplicate(snippet)}
              >
                Duplicate
              </button>
              <button
                type="button"
                aria-label={`Delete ${snippet.name}`}
                className="text-zinc-400 hover:text-rose-300"
                onClick={() => {
                  setDeleting(snippet);
                }}
              >
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
      {editing && (
        <SnippetDialog
          initial={editing}
          scope={scopeFor(editing)}
          onCancel={() => {
            setEditing(null);
          }}
          onSave={async (draft) => {
            await useSnippets.getState().save(draft);
            setEditing(null);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete snippet?"
          message={`"${deleting.name}" (${deleting.prefix}) will be removed.`}
          confirmLabel="Delete"
          onConfirm={() => {
            const snippet = deleting;
            setDeleting(null);
            useSnippets
              .getState()
              .remove(snippet.id)
              .catch((caught: unknown) => {
                setError(toAppError(caught).message);
              });
          }}
          onCancel={() => {
            setDeleting(null);
          }}
        />
      )}
    </section>
  );
}
