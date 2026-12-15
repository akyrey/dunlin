import { Button, ContextMenu, type ContextMenuItem, Modal } from "@roost/ui";
import { useCallback, useEffect, useId, useState } from "react";

import {
  type AppError,
  type FilterPreset,
  filterPresetDelete,
  filterPresetList,
  filterPresetSave,
  toAppError,
} from "../../ipc";
import { type PresetState, isEmptyPreset, parsePreset, serializePreset } from "./presets";

type Props = {
  connectionId: string;
  tableKey: string;
  current: PresetState;
  onApply: (state: PresetState) => void;
};

/** Named filters per table, kept in the store (task 11.9). */
export function FilterPresets({ connectionId, tableKey, current, onApply }: Props) {
  const [presets, setPresets] = useState<FilterPreset[]>([]);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const close = useCallback(() => {
    setAt(null);
  }, []);

  // Bumped after a save or delete to read the list again.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let stale = false;
    filterPresetList(connectionId, tableKey).then(
      (loaded) => {
        if (!stale) setPresets(loaded);
      },
      (caught: unknown) => {
        if (!stale) setError(toAppError(caught));
      },
    );
    return () => {
      stale = true;
    };
  }, [connectionId, tableKey, version]);

  const apply = (preset: FilterPreset) => {
    const state = parsePreset(preset.state);
    if (state) {
      setError(null);
      onApply(state);
    } else {
      setError({ code: "invalid_argument", message: `The preset “${preset.name}” is unreadable` });
    }
  };
  const remove = async (preset: FilterPreset) => {
    try {
      await filterPresetDelete(preset.id);
      setVersion((v) => v + 1);
    } catch (caught) {
      setError(toAppError(caught));
    }
  };

  const items: ContextMenuItem[] = [
    ...presets.map((preset) => ({
      label: preset.name,
      onSelect: () => {
        apply(preset);
      },
    })),
    {
      label: "Save current filter…",
      onSelect: () => {
        setNaming(true);
      },
    },
    ...presets.map((preset) => ({
      label: `Delete “${preset.name}”`,
      destructive: true,
      onSelect: () => void remove(preset),
    })),
  ];

  return (
    <>
      <Button
        variant="ghost"
        className="py-0.5 text-xs"
        title="Saved filters for this table"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt({ x: box.left, y: box.bottom + 2 });
        }}
      >
        Presets ▾
      </Button>
      {error && (
        <span role="alert" className="text-rose-300">
          {error.message}
        </span>
      )}
      {at && <ContextMenu label="Filter presets" x={at.x} y={at.y} items={items} onClose={close} />}
      {naming && (
        <SavePresetDialog
          existing={presets.map((p) => p.name)}
          empty={isEmptyPreset(current)}
          onCancel={() => {
            setNaming(false);
          }}
          onSave={async (name) => {
            await filterPresetSave({
              connectionId,
              tableKey,
              name,
              state: serializePreset(current),
            });
            setNaming(false);
            setError(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </>
  );
}

type DialogProps = {
  existing: readonly string[];
  /** Nothing is filtered or sorted: the preset would show the whole table. */
  empty: boolean;
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
};

function SavePresetDialog({ existing, empty, onSave, onCancel }: DialogProps) {
  const nameId = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<AppError | null>(null);
  const replaces = existing.includes(name.trim());
  const save = async () => {
    if (!name.trim()) return;
    try {
      await onSave(name.trim());
    } catch (caught) {
      setError(toAppError(caught));
    }
  };
  return (
    <Modal
      title="Save filter preset"
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => void save()}>
            {replaces ? "Replace" : "Save"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor={nameId} className="flex flex-col gap-1">
          Name
          <input
            id={nameId}
            className="input"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        <p className="text-xs text-zinc-400">
          The preset keeps the filter, the value conditions and the sort.
          {empty && " Nothing is filtered or sorted now, so it will show the whole table."}
          {replaces && " A preset with this name already exists and will be replaced."}
        </p>
        {error && (
          <p role="alert" className="text-xs text-rose-300">
            {error.message}
          </p>
        )}
      </form>
    </Modal>
  );
}
