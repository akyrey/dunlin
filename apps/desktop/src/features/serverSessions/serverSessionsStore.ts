/** Which session's server sessions dialog is open (task 11.20). */
import { create } from "zustand";

type ServerSessionsState = {
  openFor: string | null;
  open: (sessionId: string) => void;
  close: () => void;
};

export const useServerSessions = create<ServerSessionsState>()((set) => ({
  openFor: null,
  open: (sessionId) => {
    set({ openFor: sessionId });
  },
  close: () => {
    set({ openFor: null });
  },
}));
