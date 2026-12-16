import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";

import type { Settings } from "../../ipc";
import { DEFAULT_SETTINGS } from "./defaults";
import { useSettings } from "./settingsStore";
import { changeZoom } from "./useInterfaceZoom";

let saved: Settings[] = [];

beforeEach(() => {
  saved = [];
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, uiScale: 140 } });
  mockIPC((cmd, payload) => {
    if (cmd !== "settings_set") return null;
    const { settings } = (payload as { args: { settings: Settings } }).args;
    saved.push(settings);
    return settings;
  });
});

afterEach(() => {
  clearMocks();
  useSettings.setState({ settings: DEFAULT_SETTINGS });
});

describe("changeZoom", () => {
  it("saves the stepped zoom and stops at the bounds", async () => {
    await changeZoom("zoom-in");
    await changeZoom("zoom-in");

    expect(saved.map((s) => s.uiScale)).toEqual([150]);
    expect(useSettings.getState().settings.uiScale).toBe(150);

    await changeZoom("zoom-reset");
    expect(useSettings.getState().settings.uiScale).toBe(100);
  });
});
