import { Button } from "@roost/ui";
import { useId, useState } from "react";

import { type ParsedConnectionUrl, parseConnectionUrl } from "../connectionUrl";

type Props = {
  /** Fills the form; resolves with why it could not, or `null`. */
  onFill: (url: ParsedConnectionUrl) => string | null;
};

/** "Fill from URL" (task 11.18). A URL that cannot be read changes nothing. */
export function UrlField({ onFill }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fill = () => {
    const parsed = parseConnectionUrl(text);
    const problem = parsed.ok ? onFill(parsed.value) : parsed.error;
    setError(problem);
    // The URL may hold a password: once used, it does not stay in the field.
    if (problem === null) setText("");
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-zinc-400">
        Fill from URL
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          className="input min-w-0 flex-1 font-mono text-xs"
          placeholder="postgres://user@host:5432/database"
          spellCheck={false}
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              fill();
            }
          }}
        />
        <Button disabled={!text.trim()} onClick={fill}>
          Fill
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
