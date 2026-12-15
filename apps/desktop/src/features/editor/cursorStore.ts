/** The focused editor's cursor position, for the status bar (task 11.14). */
import type { EditorState } from "@codemirror/state";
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

/** Code points, so an emoji counts once; surrogate halves are the second unit of a pair. */
function codePoints(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0xdc00 || unit > 0xdfff) count++;
  }
  return count;
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** `Ln 12, Col 5`, plus `(34 chars, 3 lines)` with a selection. Columns and characters count code points. */
export function describeCursor(state: EditorState): string {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const column = codePoints(line.text.slice(0, main.head - line.from)) + 1;
  const position = `Ln ${String(line.number)}, Col ${String(column)}`;
  if (main.empty) return position;
  const chars = codePoints(state.sliceDoc(main.from, main.to));
  const lines = state.doc.lineAt(main.to).number - state.doc.lineAt(main.from).number + 1;
  return `${position} (${plural(chars, "char", "chars")}, ${plural(lines, "line", "lines")})`;
}
