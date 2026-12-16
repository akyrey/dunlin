/** Pinned tables and views (task 11.23), per saved connection, kept in localStorage under
 * `dunlin.pins.<connection id>` as table keys. A UI convenience: a pin whose object is gone is
 * dropped when its database's objects load, without an error. */
import { create } from "zustand";

import type { NamespaceRef, TableRef } from "../../ipc";
import { tableKey } from "../workspace/workspaceStore";

const PREFIX = "dunlin.pins.";

type PinsState = {
  /** Table keys by connection id; loaded on first use. */
  pins: Record<string, readonly string[]>;
  pinsOf: (connectionId: string) => readonly string[];
  toggle: (connectionId: string, table: TableRef) => void;
  /** Drops the pins in `namespace` that are not among `names`. */
  prune: (connectionId: string, namespace: NamespaceRef, names: readonly string[]) => void;
};

function load(connectionId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PREFIX + connectionId) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    // Unreadable pins are not worth failing over: start without any.
    return [];
  }
}

/** Whether a table key (`[catalog, schema, name]`) is in `namespace`. */
function inNamespace(key: string, namespace: NamespaceRef): boolean {
  try {
    const parsed: unknown = JSON.parse(key);
    return (
      Array.isArray(parsed) && parsed[0] === namespace.catalog && parsed[1] === namespace.schema
    );
  } catch {
    return false;
  }
}

function save(connectionId: string, keys: readonly string[]): void {
  try {
    localStorage.setItem(PREFIX + connectionId, JSON.stringify(keys));
  } catch {
    // A full or disabled storage only loses the pins after a restart.
  }
}

export const usePins = create<PinsState>()((set, get) => {
  const put = (connectionId: string, keys: readonly string[]) => {
    save(connectionId, keys);
    set({ pins: { ...get().pins, [connectionId]: keys } });
  };
  return {
    pins: {},

    pinsOf: (connectionId) => get().pins[connectionId] ?? load(connectionId),

    toggle: (connectionId, table) => {
      const key = tableKey(table);
      const current = get().pinsOf(connectionId);
      put(
        connectionId,
        current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
      );
    },

    prune: (connectionId, namespace, names) => {
      const current = get().pinsOf(connectionId);
      const existing = new Set(names.map((name) => tableKey({ namespace, name })));
      const kept = current.filter((key) => !inNamespace(key, namespace) || existing.has(key));
      if (kept.length !== current.length) put(connectionId, kept);
    },
  };
});
