/** A grid's column layout, held by the app so the column picker and copy can read it
 * (task 11.3); kept per table when `storageKey` is given (task 11.9). */
import { EMPTY_LAYOUT, type GridLayout } from "@roost/grid";
import { useCallback, useState } from "react";

import { loadLayout, saveLayout } from "./layoutMemory";

type Held = { storageKey: string | undefined; signature: string; layout: GridLayout };

const initial = (storageKey: string | undefined, names: readonly string[]): GridLayout =>
  storageKey ? loadLayout(storageKey, names) : EMPTY_LAYOUT;

/** The layout for `names`. It starts over when the columns change, so a layout made for one
 * query's result is not applied to the next one's; a saved one is read again then. */
export function useGridLayout(
  storageKey: string | undefined,
  names: readonly string[],
): [GridLayout, (layout: GridLayout) => void] {
  const signature = names.join("\u0000");
  const [held, setHeld] = useState<Held>(() => ({
    storageKey,
    signature,
    layout: initial(storageKey, names),
  }));
  const stale = held.storageKey !== storageKey || held.signature !== signature;
  const current = stale ? { storageKey, signature, layout: initial(storageKey, names) } : held;
  if (stale) setHeld(current);
  const change = useCallback(
    (layout: GridLayout) => {
      setHeld((now) => ({ ...now, layout }));
      if (storageKey) saveLayout(storageKey, layout);
    },
    [storageKey],
  );
  return [current.layout, change];
}
