/** One chip per open connection, above the tabs, when two or more are open (task 11.26).
 * Each session keeps its own workspace, so switching brings its tabs back as they were. */
import { ContextMenu, type ContextMenuItem, copyWithToast, toast } from "@roost/ui";
import { useState } from "react";

import type { ConnectionProfile, SessionInfo } from "../../ipc";
import { ConnectionMark } from "../connections/ConnectionMark";
import { connectionUrl } from "../connections/connectionUrl";
import { useSchema } from "../schema/schemaStore";
import { disconnect } from "./disconnect";
import { openOrder } from "./order";
import { useSessions } from "./sessionsStore";

type Menu = { profile: ConnectionProfile; session: SessionInfo; x: number; y: number };

export function ConnectionsBar({ profiles }: { profiles: readonly ConnectionProfile[] }) {
  const sessions = useSessions((s) => s.sessions);
  const active = useSessions((s) => s.activeConnectionId);
  const [menu, setMenu] = useState<Menu | null>(null);
  const open = openOrder(sessions).flatMap((id) => {
    const profile = profiles.find((p) => p.id === id);
    const session = sessions[id];
    return profile && session ? [{ profile, session }] : [];
  });
  if (open.length < 2) return null;

  return (
    <nav
      aria-label="Open connections"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-900/60 px-2 py-1"
    >
      {open.map(({ profile, session }) => (
        <button
          key={profile.id}
          type="button"
          aria-pressed={profile.id === active}
          className={`flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 text-xs ${
            profile.id === active
              ? "bg-zinc-800 text-zinc-100"
              : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
          }`}
          onClick={() => {
            useSessions.getState().activate(profile.id);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ profile, session, x: e.clientX, y: e.clientY });
          }}
        >
          <ConnectionMark driver={session.driver} color={profile.color} />
          <span>{profile.name}</span>
          {session.readOnly && (
            <span className="rounded bg-amber-900/60 px-1 text-[10px] uppercase text-amber-300">
              read-only
            </span>
          )}
        </button>
      ))}
      {menu && (
        <ContextMenu
          label={`Actions for ${menu.profile.name}`}
          x={menu.x}
          y={menu.y}
          items={chipMenu(menu.profile, menu.session)}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
    </nav>
  );
}

function chipMenu(profile: ConnectionProfile, session: SessionInfo): ContextMenuItem[] {
  return [
    {
      label: "Refresh schema",
      onSelect: () => void useSchema.getState().refresh(session.sessionId),
    },
    {
      // Never the password or the SSH settings (task 11.18).
      label: "Copy as URL",
      onSelect: () => void copyWithToast(connectionUrl(profile), "the connection URL"),
    },
    {
      label: "Close connection",
      destructive: true,
      // Refused while a table has unapplied edits, as from the sidebar.
      onSelect: () =>
        void disconnect(profile.id).then((problem) => {
          if (problem) toast.error(problem);
        }),
    },
  ];
}
