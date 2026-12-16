import { CodeEditor as KitCodeEditor } from "@roost/editor";
import type { ComponentProps } from "react";

import { useSettings } from "../settings/settingsStore";
import { type CodeLanguage, LANGUAGES } from "./languages";

type Props = Omit<ComponentProps<typeof KitCodeEditor>, "languages" | "language" | "keymap"> & {
  language: CodeLanguage;
};

/** Highlighted, editable text: the cell viewer's editor for JSON, XML and long text, with the
 * user's editor keys (Vim mode, task 11.12) as in the SQL editor. */
export function CodeEditor(props: Props) {
  const keymap = useSettings((s) => s.settings.editorKeymap);
  return <KitCodeEditor {...props} keymap={keymap} languages={LANGUAGES} />;
}
