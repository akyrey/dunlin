import { useState } from "react";

import { Button } from "@roost/ui";
import { formatJson, minifyJson } from "../lib/jsonFormat";

type Props = {
  /** The editor's current text. */
  text: string;
  /** Receives the reformatted text; never called when `text` is not valid JSON. */
  onChange: (text: string) => void;
  disabled?: boolean;
};

const NOT_JSON = "Not valid JSON; the text was left as it is.";

/** "Format" and "Minify" for an editor holding JSON. Text that does not parse is left alone and
 * an inline error says so, until the text changes. */
export function JsonFormatActions({ text, onChange, disabled = false }: Props) {
  // Remembers which text failed, so the error goes away as soon as the text differs.
  const [failedFor, setFailedFor] = useState<string | null>(null);

  const apply = (transform: (text: string) => string | null) => {
    const next = transform(text);
    if (next === null) {
      setFailedFor(text);
      return;
    }
    setFailedFor(null);
    if (next !== text) onChange(next);
  };

  return (
    <div role="group" aria-label="Format JSON" className="flex min-w-0 items-center gap-1">
      <Button
        variant="ghost"
        className="px-1 text-xs"
        disabled={disabled}
        onClick={() => {
          apply(formatJson);
        }}
      >
        Format
      </Button>
      <Button
        variant="ghost"
        className="px-1 text-xs"
        disabled={disabled}
        onClick={() => {
          apply(minifyJson);
        }}
      >
        Minify
      </Button>
      {failedFor === text && (
        <p role="alert" className="truncate text-[11px] text-rose-300">
          {NOT_JSON}
        </p>
      )}
    </div>
  );
}
