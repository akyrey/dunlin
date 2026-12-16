/** The focused editor's cursor position, for the status bar (task 11.14). */
import { create } from "zustand";

type CursorState = {
  /** The editor that wrote `text`, so an editor losing focus clears only its own. */
  owner: string | null;
  text: string | null;
  show: (owner: string, text: string) => void;
  clear: (owner: string) => void;
};

export const useCursor = create<CursorState>()((set, get) => ({
  owner: null,
  text: null,
  show: (owner, text) => {
    set({ owner, text });
  },
  clear: (owner) => {
    if (get().owner === owner) set({ owner: null, text: null });
  },
}));
