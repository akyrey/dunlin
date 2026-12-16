import { nextZoom, zoomAction } from "./zoom";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("interface zoom", () => {
  it("steps by 10 within 80 to 150 and resets to 100", () => {
    expect(nextZoom(100, "zoom-in")).toBe(110);
    expect(nextZoom(150, "zoom-in")).toBe(150);
    expect(nextZoom(90, "zoom-out")).toBe(80);
    expect(nextZoom(80, "zoom-out")).toBe(80);
    expect(nextZoom(130, "zoom-reset")).toBe(100);
  });

  it("matches the zoom keys with the platform's modifier only", () => {
    expect(zoomAction(key({ key: "=", metaKey: true }), true)).toBe("zoom-in");
    expect(zoomAction(key({ key: "+", metaKey: true, shiftKey: true }), true)).toBe("zoom-in");
    expect(zoomAction(key({ key: "-", metaKey: true }), true)).toBe("zoom-out");
    expect(zoomAction(key({ key: "0", metaKey: true }), true)).toBe("zoom-reset");
    expect(zoomAction(key({ key: "-", ctrlKey: true }), false)).toBe("zoom-out");
    expect(zoomAction(key({ key: "-", ctrlKey: true }), true)).toBeNull();
    expect(zoomAction(key({ key: "=", metaKey: true, altKey: true }), true)).toBeNull();
    expect(zoomAction(key({ key: "=" }), true)).toBeNull();
  });
});
