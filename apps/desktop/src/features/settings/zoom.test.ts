import { matchShortcut } from "../shortcuts/registry";
import { nextZoom } from "./zoom";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("interface zoom", () => {
  it("steps by 10 within 80 to 150 and resets to 100", () => {
    expect(nextZoom(100, "zoom-in")).toBe(110);
    expect(nextZoom(150, "zoom-in")).toBe(150);
    expect(nextZoom(90, "zoom-out")).toBe(80);
    expect(nextZoom(80, "zoom-out")).toBe(80);
    expect(nextZoom(130, "zoom-reset")).toBe(100);
  });

  it("matches the zoom keys in the shortcut registry", () => {
    // The test environment is not a Mac, so Mod is Ctrl.
    expect(matchShortcut(key({ key: "=", ctrlKey: true }))).toBe("zoom-in");
    expect(matchShortcut(key({ key: "+", code: "Equal", ctrlKey: true, shiftKey: true }))).toBe(
      "zoom-in",
    );
    expect(matchShortcut(key({ key: "-", ctrlKey: true }))).toBe("zoom-out");
    expect(matchShortcut(key({ key: "0", ctrlKey: true }))).toBe("zoom-reset");
    expect(matchShortcut(key({ key: "-" }))).toBeNull();
    expect(matchShortcut(key({ key: "=", ctrlKey: true, altKey: true }))).toBeNull();
  });
});
