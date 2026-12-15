import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_SETTINGS } from "../settings/defaults";
import { useSettings } from "../settings/settingsStore";
import { type EditorHandle, SqlEditor } from "./SqlEditor";

const mod = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };

function renderEditor(running = false) {
  const props = {
    onRun: vi.fn(),
    onCancel: vi.fn(),
    onSave: vi.fn(),
  };
  render(
    <SqlEditor
      initialText="SELECT 1"
      driver="sqlite"
      completion={undefined}
      ranges={null}
      errorRange={null}
      running={running}
      onChange={vi.fn()}
      onFormatError={vi.fn()}
      handleRef={createRef<EditorHandle>()}
      {...props}
    />,
  );
  return { ...props, content: screen.getByLabelText("SQL editor") };
}

const key = (target: Element, init: KeyboardEventInit) => fireEvent.keyDown(target, init);

afterEach(() => {
  useSettings.setState({ settings: DEFAULT_SETTINGS });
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
});
