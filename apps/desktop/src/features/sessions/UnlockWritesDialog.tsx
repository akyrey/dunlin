/** Asks before unlocking writes on a read-only connection (task 11.22), naming it. */
import { ConfirmDialog } from "@roost/ui";

import type { ConnectionProfile } from "../../ipc";
import { useSessions } from "./sessionsStore";
import { setWrites } from "./writes";

export function UnlockWritesDialog({ profiles }: { profiles: readonly ConnectionProfile[] }) {
  const unlocking = useSessions((s) => s.unlocking);
  if (!unlocking) return null;
  const name = profiles.find((p) => p.id === unlocking)?.name ?? "this connection";
  const close = () => {
    useSessions.getState().askUnlock(null);
  };
  return (
    <ConfirmDialog
      title={`Unlock writes on ${name}?`}
      message={`${name} is read-only. Unlocking reconnects it so statements can change data, until you lock it again or close it. The connection stays read-only when it is opened again.`}
      confirmLabel="Unlock writes"
      onConfirm={() => {
        close();
        void setWrites(unlocking, true);
      }}
      onCancel={close}
    />
  );
}
