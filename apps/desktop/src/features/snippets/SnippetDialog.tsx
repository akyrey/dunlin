import { Button, Modal } from "@roost/ui";
import { useId, useState } from "react";

import { type AppError, type SnippetDraft, toAppError } from "../../ipc";

type Props = {
  /** The snippet to edit, or a new one's starting values. */
  initial: SnippetDraft;
  /** The connection "only for" means: the snippet's own, else the active one. `null` offers
   * no choice: the snippet is for every connection. */
  scope: { id: string; name: string } | null;
  onSave: (draft: SnippetDraft) => Promise<void>;
  onCancel: () => void;
};

/** Creates or edits a snippet (task 11.15). The backend checks the fields again. */
export function SnippetDialog({ initial, scope, onSave, onCancel }: Props) {
  const ids = { name: useId(), prefix: useId(), body: useId() };
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<AppError | null>(null);
  const change = (patch: Partial<SnippetDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };
  const ready =
    draft.name.trim() !== "" && /^\S+$/.test(draft.prefix.trim()) && !!draft.body.trim();
  const save = async () => {
    if (!ready) return;
    try {
      await onSave(draft);
    } catch (caught) {
      setError(toAppError(caught));
    }
  };
  return (
    <Modal
      title={initial.id ? "Edit snippet" : "New snippet"}
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex gap-3">
          <label htmlFor={ids.name} className="flex flex-1 flex-col gap-1">
            Name
            <input
              id={ids.name}
              className="input"
              autoFocus
              value={draft.name}
              onChange={(e) => {
                change({ name: e.target.value });
              }}
            />
          </label>
          <label htmlFor={ids.prefix} className="flex w-32 flex-col gap-1">
            Prefix
            <input
              id={ids.prefix}
              className="input font-mono"
              value={draft.prefix}
              onChange={(e) => {
                change({ prefix: e.target.value });
              }}
            />
          </label>
        </div>
        <label htmlFor={ids.body} className="flex flex-col gap-1">
          Body
          <textarea
            id={ids.body}
            className="input h-40 font-mono text-xs"
            spellCheck={false}
            value={draft.body}
            onChange={(e) => {
              change({ body: e.target.value });
            }}
          />
        </label>
        <p className="text-xs text-zinc-400">
          Type the prefix in the editor to insert the body. <code>{"${1:name}"}</code> marks a field
          to fill in, Tab moves to the next one, and <code>{"${0}"}</code> is where the cursor ends
          up.
        </p>
        {scope && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-xs text-zinc-400">Offer it for</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={draft.connectionId === scope.id}
                onChange={() => {
                  change({ connectionId: scope.id });
                }}
              />
              {scope.name} only
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={draft.connectionId === null}
                onChange={() => {
                  change({ connectionId: null });
                }}
              />
              Every connection
            </label>
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-xs text-rose-300">
            {error.message}
          </p>
        )}
      </form>
    </Modal>
  );
}
