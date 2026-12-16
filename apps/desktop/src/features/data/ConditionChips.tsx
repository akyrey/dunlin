/** The "Filter by this value" conditions applied to a table (task 11.8), as removable chips. */
import type { ConditionArg } from "../../ipc";
import { describeCondition } from "./conditions";

type ChipsProps = {
  conditions: readonly ConditionArg[];
  onRemove: (index: number) => void;
};

/** The applied conditions, each removable. */
export function ConditionChips({ conditions, onRemove }: ChipsProps) {
  return (
    <>
      {conditions.map((condition, index) => {
        const text = describeCondition(condition);
        return (
          <span
            key={JSON.stringify(condition)}
            className="flex max-w-80 items-center gap-1 rounded bg-sky-950 px-2 py-0.5 text-sky-200"
          >
            <span className="truncate font-mono" title={text}>
              {text}
            </span>
            <button
              type="button"
              aria-label={`Remove ${text}`}
              className="text-sky-400 hover:text-sky-100"
              onClick={() => {
                onRemove(index);
              }}
            >
              ×
            </button>
          </span>
        );
      })}
    </>
  );
}
