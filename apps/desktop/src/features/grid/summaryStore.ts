/** The selection summary of the grid used last, for the status bar (task 11.11). */
import { create } from "zustand";

type SummaryState = {
  /** The owning grid, so a grid that goes away clears only its own text. */
  owner: string | null;
  text: string | null;
  show: (owner: string, text: string | null) => void;
  clear: (owner: string) => void;
};

export const useSelectionSummary = create<SummaryState>()((set, get) => ({
  owner: null,
  text: null,
  show: (owner, text) => {
    set({ owner, text });
  },
  clear: (owner) => {
    if (get().owner === owner) set({ owner: null, text: null });
  },
}));
