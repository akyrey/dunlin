/** Snippets (task 11.15), loaded once and kept in step with the store. */
import { create } from "zustand";

import {
  type AppError,
  type Snippet,
  type SnippetDraft,
  snippetDelete,
  snippetList,
  snippetSave,
  toAppError,
} from "../../ipc";
import { byPrefix } from "./model";

type SnippetsState = {
  snippets: Snippet[];
  error: AppError | null;
  load: () => Promise<void>;
  /** Creates or updates a snippet; resolves with what was stored. */
  save: (draft: SnippetDraft) => Promise<Snippet>;
  remove: (id: string) => Promise<void>;
};

export const useSnippets = create<SnippetsState>()((set, get) => ({
  snippets: [],
  error: null,

  load: async () => {
    try {
      set({ snippets: await snippetList(), error: null });
    } catch (caught) {
      set({ error: toAppError(caught) });
    }
  },

  save: async (draft) => {
    const saved = await snippetSave(draft);
    set({ snippets: [...get().snippets.filter((s) => s.id !== saved.id), saved].sort(byPrefix) });
    return saved;
  },

  remove: async (id) => {
    await snippetDelete(id);
    set({ snippets: get().snippets.filter((s) => s.id !== id) });
  },
}));
