import type { ConnectionProfile, QueryResult, SessionInfo } from "../ipc";
import { useSelectionSummary } from "../features/grid/summaryStore";
import { useCursor } from "../features/editor/cursorStore";
import { useSessions } from "../features/sessions/sessionsStore";
import { setWrites } from "../features/sessions/writes";

type Props = {
  profile: ConnectionProfile | null;
  session: SessionInfo | null;
  result: QueryResult | null;
};

export function StatusBar({ profile, session, result }: Props) {
  const selection = useSelectionSummary((s) => s.text);
  const cursor = useCursor((s) => s.text);
  return (
    <footer className="flex h-7 items-center gap-3 border-t border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-400">
      {profile ? (
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: profile.color ?? "transparent" }}
          />
          <span className="text-zinc-200">{profile.name}</span>
          {session?.readOnly && (
            <button
              type="button"
              className="rounded bg-amber-900/60 px-1.5 uppercase text-amber-300 hover:bg-amber-800/70"
              title="Unlock writes for this session"
              onClick={() => {
                useSessions.getState().askUnlock(session.connectionId);
              }}
            >
              read-only
            </button>
          )}
          {session && profile.readOnly && !session.readOnly && (
            <>
              <span className="rounded bg-rose-700 px-1.5 font-semibold uppercase text-white">
                writes unlocked
              </span>
              <button
                type="button"
                className="rounded px-1.5 text-zinc-200 hover:bg-zinc-800"
                title="Make this session read-only again"
                onClick={() => void setWrites(session.connectionId, false)}
              >
                Lock
              </button>
            </>
          )}
        </span>
      ) : (
        <span>No connection open</span>
      )}
      <span className="flex-1" />
      {selection && (
        <span role="status" aria-label="Selection" className="truncate text-zinc-300">
          {selection}
        </span>
      )}
      {cursor && (
        <span role="status" aria-label="Cursor" className="tabular-nums text-zinc-300">
          {cursor}
        </span>
      )}
      {result && <span>{summary(result)}</span>}
    </footer>
  );
}

function summary(result: QueryResult): string {
  const time = `${result.elapsedMs} ms`;
  if (result.outcome.kind === "affected") return `${result.outcome.rows} affected · ${time}`;
  const count = result.outcome.rows.length;
  const more = result.outcome.truncated ? "+" : "";
  return `${count}${more} ${count === 1 ? "row" : "rows"} · ${time}`;
}
