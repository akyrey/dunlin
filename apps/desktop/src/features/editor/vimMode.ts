/** Vim mode for the SQL editor (task 11.12), loaded only when the setting turns it on. */
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** Each editor's save action, for `:w`. Weak, so a closed editor is not kept alive. */
const savers = new WeakMap<EditorView, () => void>();
let loading: Promise<Extension> | null = null;

/** The Vim extension with its mode line (`--NORMAL--`, `--INSERT--`, the `:` prompt). */
export function loadVim(): Promise<Extension> {
  loading ??= import("@replit/codemirror-vim").then(
    ({ CodeMirror, vim }) => {
      // `:w` and `:write` call this; send it to the editor the command was typed in.
      CodeMirror.commands.save = (cm: { cm6: EditorView }) => {
        savers.get(cm.cm6)?.();
      };
      return vim({ status: true });
    },
    (caught: unknown) => {
      // A later attempt may succeed (e.g. after a failed chunk load).
      loading = null;
      throw caught;
    },
  );
  return loading;
}

/** Makes `:w` in `view` call `save`. */
export function onVimSave(view: EditorView, save: () => void): void {
  savers.set(view, save);
}
