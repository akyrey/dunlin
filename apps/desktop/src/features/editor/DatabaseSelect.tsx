import { useEffect, useId, useState } from "react";

import { type Namespace, type NamespaceRef, schemaNamespaces, toAppError } from "../../ipc";
import { useEditor } from "./editorStore";

type Props = {
  tabId: string;
  sessionId: string;
  /** The tab's database, else the connection's own; `null` when there is none. */
  current: NamespaceRef | null;
  disabled: boolean;
};

type Listing = { status: "loading" } | { status: "loaded"; namespaces: Namespace[] };

/** The tab's database (D-046), for connections that can switch (MySQL). Without one, a
 * statement with unqualified names fails with "No database selected". */
export function DatabaseSelect({ tabId, sessionId, current, disabled }: Props) {
  const id = useId();
  const [listing, setListing] = useState<Listing>({ status: "loading" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    schemaNamespaces(sessionId).then(
      (namespaces) => {
        if (live) setListing({ status: "loaded", namespaces });
      },
      (caught: unknown) => {
        if (!live) return;
        setListing({ status: "loaded", namespaces: [] });
        setError(`Can't list databases: ${toAppError(caught).message}`);
      },
    );
    return () => {
      live = false;
    };
  }, [sessionId]);

  const namespaces = listing.status === "loaded" ? listing.namespaces : [];
  const value = current?.schema ?? "";
  const listed = namespaces.some((n) => n.namespace.schema === value);
  const user = namespaces.filter((n) => !n.system);
  const system = namespaces.filter((n) => n.system);

  const choose = async (schema: string) => {
    const chosen = namespaces.find((n) => n.namespace.schema === schema);
    if (!chosen) return;
    setError(null);
    try {
      await useEditor.getState().setNamespace(tabId, chosen.namespace);
    } catch (caught) {
      setError(toAppError(caught).message);
    }
  };

  return (
    <span className="flex items-center gap-1 text-xs text-zinc-400">
      <label htmlFor={id}>Database</label>
      <select
        id={id}
        className="max-w-40 truncate rounded bg-zinc-800 px-1 py-0.5 text-zinc-200"
        value={value}
        disabled={disabled || listing.status === "loading"}
        title={
          disabled
            ? "Finish the running statement or the open transaction to change the database"
            : "The database unqualified table names refer to in this tab"
        }
        onChange={(e) => {
          if (e.target.value !== value) void choose(e.target.value);
        }}
      >
        {value === "" && (
          <option value="" disabled>
            {listing.status === "loading" ? "Loading…" : "Choose…"}
          </option>
        )}
        {value !== "" && !listed && <option value={value}>{value}</option>}
        {user.map((n) => (
          <option key={n.name} value={n.namespace.schema ?? ""}>
            {n.name}
          </option>
        ))}
        {system.length > 0 && (
          <optgroup label="System">
            {system.map((n) => (
              <option key={n.name} value={n.namespace.schema ?? ""}>
                {n.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {error && (
        <span role="alert" className="text-rose-300">
          {error}
        </span>
      )}
    </span>
  );
}
