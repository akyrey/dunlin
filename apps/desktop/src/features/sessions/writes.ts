import { toast } from "@roost/ui";

import { toAppError } from "../../ipc";
import { useSessions } from "./sessionsStore";

/** Unlocks or locks writes, reporting a refusal (an open transaction) as a toast. */
export async function setWrites(connectionId: string, unlocked: boolean): Promise<void> {
  try {
    await useSessions.getState().setWrites(connectionId, unlocked);
  } catch (caught) {
    const action = unlocked ? "unlock" : "lock";
    toast.error(`Can't ${action} writes: ${toAppError(caught).message}`);
  }
}
