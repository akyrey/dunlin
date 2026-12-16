/** Every keyboard shortcut in the app (task 8.10). Lookup, labels and matching come from
 * @roost/shortcuts. */
import { GRID_KEYS } from "@roost/grid";
import { type Shortcut as KitShortcut, createShortcutRegistry } from "@roost/shortcuts";

export type ShortcutGroup = "General" | "Tabs" | "Editor" | "Grid";

export type ShortcutId =
  | "palette"
  | "settings"
  | "shortcuts"
  | "zoom-in"
  | "zoom-out"
  | "zoom-reset"
  | "new-tab"
  | "close-tab"
  | "next-tab"
  | "previous-tab"
  | "focus-results"
  | "focus-connection"
  | "open-tabs"
  | "next-connection"
  | "previous-connection"
  | "run-statement"
  | "run-and-advance"
  | "run-script"
  | "explain"
  | "format-sql"
  | "cancel"
  | "save-query"
  | "toggle-comment"
  | "find"
  | "grid-copy"
  | "grid-select-all"
  | "grid-edit"
  | "grid-set-null"
  | "grid-delete-rows"
  | "grid-clear-selection"
  | "grid-find";

export type Shortcut = KitShortcut<ShortcutId, ShortcutGroup>;

export const SHORTCUTS: readonly Shortcut[] = [
  { id: "palette", group: "General", description: "Command palette", keys: ["Mod-k"] },
  { id: "settings", group: "General", description: "Settings", keys: ["Mod-,"] },
  { id: "shortcuts", group: "General", description: "Keyboard shortcuts", keys: ["Mod-Shift-/"] },
  // ⌘= and ⌘+ (⇧= on most layouts) both zoom in.
  { id: "zoom-in", group: "General", description: "Zoom in", keys: ["Mod-=", "Mod-Shift-="] },
  { id: "zoom-out", group: "General", description: "Zoom out", keys: ["Mod--"] },
  { id: "zoom-reset", group: "General", description: "Actual size", keys: ["Mod-0"] },
  { id: "new-tab", group: "Tabs", description: "New editor tab", keys: ["Mod-t"] },
  { id: "close-tab", group: "Tabs", description: "Close tab", keys: ["Mod-w"] },
  {
    id: "next-tab",
    group: "Tabs",
    description: "Next tab",
    keys: ["Ctrl-Tab", "Mod-Alt-ArrowRight"],
  },
  {
    id: "previous-tab",
    group: "Tabs",
    description: "Previous tab",
    keys: ["Ctrl-Shift-Tab", "Mod-Alt-ArrowLeft"],
  },
  { id: "focus-results", group: "Tabs", description: "Focus the results", keys: ["Mod-Alt-r"] },
  { id: "open-tabs", group: "Tabs", description: "Find an open tab", keys: ["Mod-e"] },
  {
    id: "focus-connection",
    group: "Tabs",
    description: "Go to open connection 1 to 9",
    keys: ["Mod-1", "Mod-2", "Mod-3", "Mod-4", "Mod-5", "Mod-6", "Mod-7", "Mod-8", "Mod-9"],
  },
  {
    id: "next-connection",
    group: "Tabs",
    description: "Next open connection",
    keys: ["Ctrl-Mod-ArrowRight"],
  },
  {
    id: "previous-connection",
    group: "Tabs",
    description: "Previous open connection",
    keys: ["Ctrl-Mod-ArrowLeft"],
  },
  {
    id: "run-statement",
    group: "Editor",
    description: "Run the statement at the cursor, or the selection",
    keys: ["Mod-Enter"],
  },
  {
    id: "run-and-advance",
    group: "Editor",
    description: "Run the statement at the cursor and move to the next",
    keys: ["Mod-Alt-Enter"],
  },
  {
    id: "run-script",
    group: "Editor",
    description: "Run the whole script",
    keys: ["Mod-Shift-Enter"],
  },
  {
    id: "explain",
    group: "Editor",
    description: "Explain the statement at the cursor, without running it",
    keys: ["Mod-Shift-e"],
  },
  {
    id: "format-sql",
    group: "Editor",
    description: "Format the selection, or the whole script",
    keys: ["Mod-Shift-f"],
  },
  {
    id: "cancel",
    group: "Editor",
    description: "Cancel the running statement",
    // ⌘. also works in Vim mode, where Escape belongs to the editor (task 11.12).
    keys: ["Escape", "Mod-."],
  },
  { id: "save-query", group: "Editor", description: "Save as a saved query", keys: ["Mod-s"] },
  { id: "toggle-comment", group: "Editor", description: "Toggle comment", keys: ["Mod-/"] },
  { id: "find", group: "Editor", description: "Find and replace", keys: ["Mod-f"] },
  {
    id: "grid-copy",
    group: "Grid",
    description: "Copy the selection as TSV",
    keys: GRID_KEYS["grid-copy"],
  },
  {
    id: "grid-select-all",
    group: "Grid",
    description: "Select all cells",
    keys: GRID_KEYS["grid-select-all"],
  },
  { id: "grid-edit", group: "Grid", description: "Edit the cell", keys: GRID_KEYS["grid-edit"] },
  {
    id: "grid-set-null",
    group: "Grid",
    description: "Set the cells to NULL",
    keys: GRID_KEYS["grid-set-null"],
  },
  {
    id: "grid-delete-rows",
    group: "Grid",
    description: "Delete the selected rows",
    keys: GRID_KEYS["grid-delete-rows"],
  },
  {
    id: "grid-clear-selection",
    group: "Grid",
    description: "Clear the selection",
    keys: GRID_KEYS["grid-clear-selection"],
  },
  {
    id: "grid-find",
    group: "Grid",
    description: "Find in the loaded rows",
    keys: GRID_KEYS["grid-find"],
  },
];

/** Shortcuts handled at window level (the editor and the grid handle their own). */
const GLOBAL: readonly ShortcutId[] = [
  "palette",
  "settings",
  "shortcuts",
  "zoom-in",
  "zoom-out",
  "zoom-reset",
  "new-tab",
  "close-tab",
  "next-tab",
  "previous-tab",
  "focus-results",
  "focus-connection",
  "open-tabs",
  "next-connection",
  "previous-connection",
];

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = ["General", "Tabs", "Editor", "Grid"];

export const registry = createShortcutRegistry(SHORTCUTS, GLOBAL);

export const { keysOf, bindingOf, shortcutLabel, matchShortcut } = registry;

export { isMac, matchesBinding } from "@roost/shortcuts";
