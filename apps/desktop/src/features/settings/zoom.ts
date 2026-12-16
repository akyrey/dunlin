/** Interface zoom (task 11.24): 80 to 150 percent in steps of 10, applied to the webview. */
export const ZOOM = { min: 80, max: 150, step: 10, reset: 100 } as const;

export type ZoomAction = "zoom-in" | "zoom-out" | "zoom-reset";

/** The zoom after `action`, kept within the bounds. */
export function nextZoom(current: number, action: ZoomAction): number {
  if (action === "zoom-reset") return ZOOM.reset;
  const step = action === "zoom-in" ? ZOOM.step : -ZOOM.step;
  return Math.min(ZOOM.max, Math.max(ZOOM.min, current + step));
}

/** ⌘= (or ⌘+), ⌘− and ⌘0; Ctrl elsewhere. Matched here because the shortcut registry's
 * binding format cannot name the minus key. */
export function zoomAction(event: KeyboardEvent, mac: boolean): ZoomAction | null {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod || event.altKey) return null;
  if (event.key === "=" || event.key === "+") return "zoom-in";
  if (event.key === "-" || event.key === "_") return "zoom-out";
  if (event.key === "0" && !event.shiftKey) return "zoom-reset";
  return null;
}
