import { create } from "zustand";

import type { PlanReport } from "../../ipc";

/** A plan kept to compare later plans of the same session against (D-047). */
export type PinnedPlan = {
  sql: string;
  report: PlanReport;
  analyzed: boolean;
  /** The title of the editor tab it came from. */
  tab: string;
};

type PlanCompareState = {
  /** At most one pinned plan per session: costs only compare on the same server (D-029). */
  pins: Record<string, PinnedPlan>;
  pin: (sessionId: string, plan: PinnedPlan) => void;
  unpin: (sessionId: string) => void;
  /** Forgets the pin of a session that ended. */
  dropSession: (sessionId: string) => void;
};

export const usePlanCompare = create<PlanCompareState>()((set, get) => {
  const unpin = (sessionId: string) => {
    set({
      pins: Object.fromEntries(Object.entries(get().pins).filter(([id]) => id !== sessionId)),
    });
  };
  return {
    pins: {},
    pin: (sessionId, plan) => {
      set({ pins: { ...get().pins, [sessionId]: plan } });
    },
    unpin,
    dropSession: unpin,
  };
});
