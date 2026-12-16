/** Applies the interface zoom setting to the webview, and steps it from the shortcuts. */
import { toast } from "@roost/ui";
import { useEffect } from "react";

import { setInterfaceZoom } from "../../ipc";
import { currentSettings, useSettings } from "./settingsStore";
import { type ZoomAction, nextZoom } from "./zoom";

export function useInterfaceZoom(): void {
  const uiScale = useSettings((s) => s.settings.uiScale);
  useEffect(() => {
    setInterfaceZoom(uiScale).catch(() => {
      toast.error("The interface zoom could not be changed");
    });
  }, [uiScale]);
}

/** Saves the zoom after `action`; the effect above applies it. */
export async function changeZoom(action: ZoomAction): Promise<void> {
  const settings = currentSettings();
  const uiScale = nextZoom(settings.uiScale, action);
  if (uiScale === settings.uiScale) return;
  const problem = await useSettings.getState().save({ ...settings, uiScale });
  if (problem) toast.error(`Can't change the zoom: ${problem.message}`);
}
