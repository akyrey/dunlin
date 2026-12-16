import { render, screen } from "@testing-library/react";

import { DEFAULT_SETTINGS } from "../settings/defaults";
import { useSettings } from "../settings/settingsStore";
import { CodeEditor } from "./CodeEditor";

const editor = () => (
  <CodeEditor
    initialText='{"a": 1}'
    label="Edit value"
    language="json"
    wrap={false}
    invalid={false}
    onChange={() => undefined}
  />
);

afterEach(() => {
  useSettings.setState({ settings: DEFAULT_SETTINGS });
});

describe("CodeEditor keys", () => {
  it("uses the standard keys by default", () => {
    render(editor());
    expect(screen.queryByText("--NORMAL--")).not.toBeInTheDocument();
  });

  it("follows the Vim setting, as the SQL editor does", async () => {
    useSettings.setState({ settings: { ...DEFAULT_SETTINGS, editorKeymap: "vim" } });
    render(editor());
    expect(await screen.findByText("--NORMAL--")).toBeInTheDocument();
  });
});
