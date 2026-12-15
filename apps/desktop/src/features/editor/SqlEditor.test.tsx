import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_SETTINGS } from "../settings/defaults";
import { useSettings } from "../settings/settingsStore";
import { acceptCompletion, currentCompletions, startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { useCursor } from "./cursorStore";
import { useSnippets } from "../snippets/snippetsStore";
import { type EditorHandle, SqlEditor } from "./SqlEditor";

const mod = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };

type Options = { running?: boolean; text?: string; ranges?: { start: number; end: number }[] };

const onChangeSpy = vi.fn<(text: string) => void>();

function renderEditor(options: Options | boolean = {}) {
  const {
    running = false,
    text = "SELECT 1",
    ranges = null,
  } = typeof options === "boolean" ? { running: options } : options;
  const handleRef = createRef<EditorHandle>();
  const props = {
    onRun: vi.fn(),
    onCancel: vi.fn(),
    onSave: vi.fn(),
  };
  render(
    <SqlEditor
      initialText={text}
      driver="sqlite"
      completion={undefined}
      ranges={ranges ? ranges.map((r) => ({ ...r, danger: null })) : null}
      errorRange={null}
      running={running}
      onChange={onChangeSpy}
      onFormatError={vi.fn()}
      handleRef={handleRef}
      {...props}
    />,
  );
  return { ...props, handleRef, content: screen.getByLabelText("SQL editor") };
}

const key = (target: Element, init: KeyboardEventInit) => fireEvent.keyDown(target, init);

afterEach(() => {
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  useSnippets.setState({ snippets: [] });
  onChangeSpy.mockReset();
});

describe("SqlEditor keys", () => {
  it("has no Vim mode line by default", () => {
    renderEditor();

    expect(screen.queryByText("--NORMAL--")).not.toBeInTheDocument();
  });

  it("in Vim mode shows the mode, keeps the app's shortcuts and saves on :w", async () => {
    useSettings.setState({ settings: { ...DEFAULT_SETTINGS, editorKeymap: "vim" } });
    const { content, onRun, onCancel, onSave } = renderEditor(true);
    await screen.findByText("--NORMAL--");

    key(content, { key: "Enter", code: "Enter", ...mod });
    key(content, { key: ".", code: "Period", ...mod });
    expect(onRun).toHaveBeenCalledWith(expect.anything(), "statement");
    expect(onCancel).toHaveBeenCalledTimes(1);

    key(content, { key: "i", code: "KeyI" });
    await screen.findByText("--INSERT--");
    key(content, { key: "Escape", code: "Escape" });
    await screen.findByText("--NORMAL--");
    // Escape left insert mode; it did not cancel the query.
    expect(onCancel).toHaveBeenCalledTimes(1);

    key(content, { key: ":", code: "Semicolon", shiftKey: true });
    const prompt = await waitFor(() => {
      const input = document.querySelector<HTMLInputElement>(".cm-vim-panel input");
      if (!input) throw new Error("no ex prompt");
      return input;
    });
    fireEvent.change(prompt, { target: { value: "w" } });
    // The library's ex prompt reads the legacy keyCode, so the event must carry it.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    key(prompt, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("cancels with Escape in the standard keymap", () => {
    const { content, onCancel } = renderEditor(true);

    key(content, { key: "Escape", code: "Escape" });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("runs a statement from its gutter marker, and runs and advances with the shortcut", () => {
    const text = "SELECT 1;\n\nSELECT 2;";
    const { content, onRun, handleRef } = renderEditor({
      text,
      ranges: [
        { start: 0, end: 9 },
        { start: 11, end: 20 },
      ],
    });

    // CodeMirror hides the gutters from assistive technology; the shortcuts do the same job.
    fireEvent.click(
      screen.getByRole("button", { name: "Run the statement on line 3", hidden: true }),
    );
    expect(onRun).toHaveBeenLastCalledWith({ from: 11, to: 11, head: 11 }, "statement");
    expect(
      screen.queryByRole("button", { name: "Run the statement on line 2", hidden: true }),
    ).toBeNull();

    handleRef.current?.focusAt(3);
    key(content, { key: "Enter", code: "Enter", altKey: true, ...mod });
    expect(onRun).toHaveBeenLastCalledWith({ from: 3, to: 3, head: 3 }, "statement");
    expect(handleRef.current?.selection().head).toBe(11);

    // The last statement runs and the cursor stays.
    key(content, { key: "Enter", code: "Enter", altKey: true, ...mod });
    expect(handleRef.current?.selection().head).toBe(11);
  });

  it("reports the cursor while focused and clears it on blur", async () => {
    const { content, handleRef } = renderEditor({ text: "SELECT 1;\nSELECT 22;" });
    expect(useCursor.getState().text).toBeNull();

    handleRef.current?.focusAt(14);
    await waitFor(() => {
      expect(useCursor.getState().text).toBe("Ln 2, Col 5");
    });

    content.blur();
    await waitFor(() => {
      expect(useCursor.getState().text).toBeNull();
    });
  });

  it("completes a snippet by its prefix and tabs through its fields", async () => {
    useSnippets.setState({
      snippets: [
        {
          id: "s1",
          connectionId: null,
          name: "Select from",
          prefix: "sel",
          body: "SELECT ${1:cols} FROM ${2:tbl};",
          updatedAt: 0,
        },
      ],
    });
    const { content, handleRef } = renderEditor({ text: "sel" });
    handleRef.current?.focusAt(3);

    const view = EditorView.findFromDOM(content);
    if (!view) throw new Error("no editor view");
    startCompletion(view);
    await waitFor(() => {
      expect(currentCompletions(view.state).map((c) => c.label)).toContain("sel");
    });
    // Accepting is ignored for a moment after the list opens (CodeMirror's interactionDelay).
    await waitFor(() => {
      expect(acceptCompletion(view)).toBe(true);
    });

    expect(onChangeSpy).toHaveBeenLastCalledWith("SELECT cols FROM tbl;");
    // The first field is selected; Tab moves to the next.
    expect(handleRef.current?.selection()).toMatchObject({ from: 7, to: 11 });
    key(content, { key: "Tab", code: "Tab" });
    expect(handleRef.current?.selection()).toMatchObject({ from: 17, to: 20 });
  });
});
