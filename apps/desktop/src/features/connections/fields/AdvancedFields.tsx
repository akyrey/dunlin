import { Field } from "./Field";

interface AdvancedFieldsProps {
  queryTimeoutSecs: number | null;
  onChange: (queryTimeoutSecs: number | null) => void;
}

/** Rarely changed settings, folded away. Open when one of them is set. */
export function AdvancedFields({ queryTimeoutSecs, onChange }: AdvancedFieldsProps) {
  return (
    <details open={queryTimeoutSecs !== null} className="flex flex-col gap-2">
      <summary className="cursor-pointer text-xs text-zinc-400">Advanced</summary>
      <Field label="Query timeout in seconds">
        <input
          type="number"
          min={1}
          step={1}
          placeholder="None"
          value={queryTimeoutSecs ?? ""}
          onChange={(e) => {
            const text = e.target.value.trim();
            onChange(text === "" ? null : Number(text));
          }}
          className="input w-40"
        />
      </Field>
    </details>
  );
}
