import { Button, ContextMenu } from "@roost/ui";
import { useCallback, useState } from "react";

import type { ConditionArg, TypeCategory, Value } from "../../ipc";
import { choicesFor, describeCondition } from "./conditions";

/** The focused cell the menu offers conditions for. */
export type FocusedCell = { column: string; category: TypeCategory; value: Value };

type MenuProps = {
  cell: FocusedCell | null;
  onAdd: (condition: ConditionArg) => void;
};

/** "Filter by value": conditions on the focused cell's value (task 11.8). */
export function ValueFilterMenu({ cell, onAdd }: MenuProps) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => {
    setAt(null);
  }, []);
  return (
    <>
      <Button
        variant="ghost"
        className="py-0.5 text-xs"
        disabled={!cell}
        title={
          cell ? `Filter by the value of ${cell.column}` : "Select a cell to filter by its value"
        }
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom + 2 });
        }}
      >
        Filter by value ▾
      </Button>
      {at && cell && (
        <ContextMenu
          label={`Filter by ${cell.column}`}
          x={at.x}
          y={at.y}
          items={choicesFor(cell.column, cell.category, cell.value).map((choice) => ({
            label: choice.label,
            onSelect: () => {
              onAdd(choice.condition);
            },
          }))}
          onClose={close}
        />
      )}
    </>
  );
}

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
