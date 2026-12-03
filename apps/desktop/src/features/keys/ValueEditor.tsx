import { Button } from "@roost/ui";
import type { KeyEdit } from "../../ipc";
import { JsonFormatActions } from "../../components/JsonFormatActions";
import { ACTIONS, buildEdit, type Field, fieldsOf, type Inputs } from "./edits";

export type EditRequest = { edit: KeyEdit; removes: boolean };

type Props = {
  keyType: string;
  inputs: Inputs;
  onInputs: (inputs: Inputs) => void;
  onEdit: (request: EditRequest) => void;
  onInvalid: (message: string) => void;
};

const LABELS: Record<Field, string> = {
  value: "Value",
  field: "Field",
  index: "Index",
  member: "Member",
  score: "Score",
};

/** Inputs and actions for the elements of a key; selecting a grid row fills the inputs. */
export function ValueEditor({ keyType, inputs, onInputs, onEdit, onInvalid }: Props) {
  const actions = ACTIONS[keyType];
  if (!actions) return null;
  // A string key is its value, so the editor takes the space the grid leaves.
  const fills = keyType === "string";
  return (
    <form
      aria-label="Edit value"
      className={`flex flex-wrap gap-3 border-t border-zinc-800 px-3 py-2 text-sm ${
        fills ? "min-h-56 flex-1 items-stretch" : "min-h-40 items-end"
      }`}
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      {fieldsOf(keyType).map((field) => (
        <label
          key={field}
          className={`flex flex-col gap-1 text-zinc-400 ${
            field === "value" ? "min-w-64 flex-1" : "w-40"
          } ${fills || field === "value" ? "self-stretch" : ""}`}
        >
          {LABELS[field]}
          {field === "value" || fills ? (
            <textarea
              className="input min-h-24 flex-1 resize-none font-mono text-sm"
              value={inputs[field] ?? ""}
              onChange={(e) => {
                onInputs({ ...inputs, [field]: e.target.value });
              }}
            />
          ) : (
            <input
              className="input py-1 font-mono text-sm"
              value={inputs[field] ?? ""}
              onChange={(e) => {
                onInputs({ ...inputs, [field]: e.target.value });
              }}
            />
          )}
        </label>
      ))}
      <div className="flex flex-wrap items-end gap-1">
        {fieldsOf(keyType).includes("value") && (
          <JsonFormatActions
            text={inputs.value ?? ""}
            onChange={(value) => {
              onInputs({ ...inputs, value });
            }}
          />
        )}
        {actions.map((action) => (
          <Button
            key={action.id}
            variant={action.removes ? "ghost" : "secondary"}
            className="py-0.5 text-sm"
            onClick={() => {
              const edit = buildEdit(action.id, inputs);
              if (typeof edit === "string") onInvalid(edit);
              else onEdit({ edit, removes: action.removes === true });
            }}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </form>
  );
}
