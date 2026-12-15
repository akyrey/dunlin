import "@testing-library/jest-dom/vitest";

// jsdom does not lay out, so its Range has no client rects. CodeMirror measures text with them in
// an animation frame, which can fire after a test ends when the suite runs under load.
const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
Range.prototype.getClientRects = () => Object.assign([], { item: () => null });
Range.prototype.getBoundingClientRect = emptyRect;

// Editor tabs are saved in localStorage; every test starts without saved tabs.
beforeEach(() => {
  localStorage.clear();
});
