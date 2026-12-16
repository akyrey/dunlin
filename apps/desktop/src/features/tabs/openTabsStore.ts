/** Whether the open tabs list is showing, and a close asked for from it (task 11.28). A close
 * goes to the session's workspace, which runs it through the tab strip's own path, so
 * unapplied edits, a running statement or an open transaction still ask first. */
import { create } from "zustand";

export type CloseRequest = { sessionId: string; key: string };

type OpenTabsState = {
  showing: boolean;
  show: () => void;
  hide: () => void;
  toggle: () => void;
  closeRequest: CloseRequest | null;
  requestClose: (request: CloseRequest) => void;
  /** The workspace took the request. */
  takeClose: () => void;
};

export const useOpenTabs = create<OpenTabsState>()((set, get) => ({
  showing: false,
  show: () => {
    set({ showing: true });
  },
  hide: () => {
    set({ showing: false });
  },
  toggle: () => {
    set({ showing: !get().showing });
  },
  closeRequest: null,
  requestClose: (request) => {
    set({ closeRequest: request });
  },
  takeClose: () => {
    set({ closeRequest: null });
  },
}));
