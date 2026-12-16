/** A 3 px bar along the top of the window in the active connection's colour (task 11.23).
 * It pulses once when writes are unlocked on a read-only connection (task 11.22). */
import type { ConnectionProfile, SessionInfo } from "../ipc";
import { useSettings } from "../features/settings/settingsStore";

type Props = { profile: ConnectionProfile | null; session: SessionInfo | null };

export function ConnectionColorBar({ profile, session }: Props) {
  const enabled = useSettings((s) => s.settings.connectionColorBar);
  if (!enabled || !profile?.color) return null;
  const unlocked = profile.readOnly && session !== null && !session.readOnly;
  return (
    <div
      // A new key restarts the pulse each time the session is unlocked.
      key={`${profile.id}:${unlocked ? "unlocked" : "guarded"}`}
      data-testid="connection-color-bar"
      aria-hidden="true"
      className={`h-[3px] shrink-0 ${unlocked ? "color-bar-pulse" : ""}`}
      style={{ backgroundColor: profile.color }}
    />
  );
}
