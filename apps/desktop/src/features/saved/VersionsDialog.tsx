import { Button, Modal } from "@roost/ui";
import { useEffect, useState } from "react";

import {
  type AppError,
  type SavedQuery,
  type SavedQueryVersion,
  savedQueryVersions,
  toAppError,
} from "../../ipc";
import { ReadOnlyCode } from "../editor/ReadOnlyCode";

type Props = {
  query: SavedQuery;
  /** Puts the version's text into the query's tab as an unsaved change. */
  onRestore: (sql: string) => void;
  onClose: () => void;
};

const firstLine = (sql: string) => sql.trim().split("\n")[0] ?? "";

/** A saved query's earlier texts, newest first, each beside the current text (task 11.16). */
export function VersionsDialog({ query, onRestore, onClose }: Props) {
  const [versions, setVersions] = useState<SavedQueryVersion[] | null>(null);
  const [chosen, setChosen] = useState<SavedQueryVersion | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    let stale = false;
    savedQueryVersions(query.id).then(
      (loaded) => {
        if (stale) return;
        setVersions(loaded);
        setChosen(loaded[0] ?? null);
      },
      (caught: unknown) => {
        if (!stale) setError(toAppError(caught));
      },
    );
    return () => {
      stale = true;
    };
  }, [query.id]);

  return (
    <Modal
      title={`Versions of ${query.name}`}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            disabled={!chosen}
            onClick={() => {
              if (chosen) onRestore(chosen.sql);
            }}
          >
            Restore
          </Button>
        </>
      }
    >
      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error.message}
        </p>
      )}
      {versions?.length === 0 && (
        <p className="text-sm text-zinc-400">
          No earlier versions. One is kept each time new SQL is saved over this query.
        </p>
      )}
      {versions && versions.length > 0 && (
        <div className="flex h-80 gap-3 text-xs">
          <ul aria-label="Versions" className="w-48 shrink-0 overflow-auto">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  aria-pressed={chosen?.id === version.id}
                  className={`w-full rounded px-2 py-1 text-left hover:bg-zinc-800 ${
                    chosen?.id === version.id ? "bg-zinc-800 text-zinc-100" : "text-zinc-400"
                  }`}
                  onClick={() => {
                    setChosen(version);
                  }}
                >
                  <span className="block">{new Date(version.savedAt).toLocaleString()}</span>
                  <span className="block truncate font-mono text-zinc-500">
                    {firstLine(version.sql)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {chosen && (
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
              <Pane title="This version" text={chosen.sql} />
              <Pane title="Current" text={query.sql} />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Pane({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-h-0 flex-col">
      <h3 className="mb-1 text-zinc-400">{title}</h3>
      <div className="min-h-0 flex-1 overflow-hidden rounded border border-zinc-800">
        <ReadOnlyCode text={text} label={title} language="sql" wrap />
      </div>
    </div>
  );
}
