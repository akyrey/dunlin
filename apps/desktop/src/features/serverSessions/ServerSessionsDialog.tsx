/** Everyone connected to the server (task 11.20): who, from where, doing what, and for how long.
 * Another session's statement can be cancelled, or the session ended, after a confirmation. */
import { Button, ConfirmDialog, Modal, Skeleton } from "@roost/ui";
import { useCallback, useEffect, useState } from "react";

import {
  type AppError,
  type EndSession,
  type ServerSession,
  serverSessionEnd,
  serverSessions,
  toAppError,
} from "../../ipc";
import { formatSeconds } from "./format";

type Loaded =
  | { status: "loading" }
  | { status: "loaded"; sessions: ServerSession[] }
  | { status: "failed"; error: AppError };

type Ending = { session: ServerSession; how: EndSession };

function confirmText({ session, how }: Ending): { title: string; message: string; label: string } {
  const who = `session ${session.id}${session.user ? ` (${session.user})` : ""}`;
  return how === "cancel"
    ? {
        title: "Cancel this query?",
        message: `The statement ${who} is running stops with an error; the session stays connected.`,
        label: "Cancel query",
      }
    : {
        title: "Terminate this session?",
        message: `The server disconnects ${who}. Its open transaction, if any, is rolled back.`,
        label: "Terminate session",
      };
}

export function ServerSessionsDialog({
  sessionId,
  readOnly,
  onClose,
}: {
  sessionId: string;
  readOnly: boolean;
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [ending, setEnding] = useState<Ending | null>(null);
  const [problem, setProblem] = useState<AppError | null>(null);

  const load = useCallback(() => {
    let stale = false;
    serverSessions(sessionId).then(
      (sessions) => {
        if (!stale) setLoaded({ status: "loaded", sessions });
      },
      (caught: unknown) => {
        if (!stale) setLoaded({ status: "failed", error: toAppError(caught) });
      },
    );
    return () => {
      stale = true;
    };
  }, [sessionId]);
  useEffect(load, [load]);

  const end = (target: Ending) => {
    setEnding(null);
    serverSessionEnd({ sessionId, serverSessionId: target.session.id, how: target.how }).then(
      () => {
        setProblem(null);
        load();
      },
      (caught: unknown) => {
        setProblem(toAppError(caught));
      },
    );
  };

  return (
    <Modal
      title="Server sessions"
      onClose={onClose}
      footer={
        <>
          <Button onClick={load}>Refresh</Button>
          <Button onClick={onClose} autoFocus>
            Close
          </Button>
        </>
      }
    >
      {problem && (
        <p role="alert" className="mb-2 text-sm text-rose-300">
          {problem.message}
        </p>
      )}
      {readOnly && (
        <p className="mb-2 text-xs text-zinc-400">
          This connection is read-only, so sessions can be listed but not ended.
        </p>
      )}
      <Body loaded={loaded} readOnly={readOnly} onEnd={setEnding} />
      {ending && (
        <ConfirmDialog
          title={confirmText(ending).title}
          message={confirmText(ending).message}
          confirmLabel={confirmText(ending).label}
          onConfirm={() => {
            end(ending);
          }}
          onCancel={() => {
            setEnding(null);
          }}
        />
      )}
    </Modal>
  );
}

function Body({
  loaded,
  readOnly,
  onEnd,
}: {
  loaded: Loaded;
  readOnly: boolean;
  onEnd: (ending: Ending) => void;
}) {
  if (loaded.status === "loading") return <Skeleton rows={6} label="Loading server sessions" />;
  if (loaded.status === "failed") {
    return (
      <p role="alert" className="text-sm text-rose-300">
        {loaded.error.message}
      </p>
    );
  }
  return (
    <div className="max-h-[60vh] overflow-auto">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-zinc-900 text-zinc-400">
          <tr>
            <th className="py-1 font-medium">Id</th>
            <th className="py-1 font-medium">User</th>
            <th className="py-1 font-medium">Database</th>
            <th className="py-1 font-medium">Client</th>
            <th className="py-1 font-medium">State</th>
            <th className="py-1 text-right font-medium">For</th>
            <th className="py-1 font-medium">Query</th>
            <th className="py-1" />
          </tr>
        </thead>
        <tbody>
          {loaded.sessions.map((s) => (
            <Row key={s.id} session={s} readOnly={readOnly} onEnd={onEnd} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({
  session,
  readOnly,
  onEnd,
}: {
  session: ServerSession;
  readOnly: boolean;
  onEnd: (ending: Ending) => void;
}) {
  const locked = readOnly || session.own;
  const why = session.own
    ? "One of Dunlin's own sessions: close its tab or the connection instead"
    : readOnly
      ? "This connection is read-only"
      : undefined;
  return (
    <tr className="border-t border-zinc-800/70 align-top">
      <td className="py-1 pr-2 font-mono">
        {session.id}
        {session.own && (
          <span className="ml-1 rounded bg-sky-900/60 px-1 text-sky-200">Dunlin</span>
        )}
      </td>
      <td className="py-1 pr-2">{session.user}</td>
      <td className="py-1 pr-2">{session.database}</td>
      <td className="py-1 pr-2">{session.client}</td>
      <td className="py-1 pr-2">{session.state}</td>
      <td className="py-1 pr-2 text-right">{formatSeconds(session.seconds)}</td>
      <td className="max-w-[16rem] truncate py-1 pr-2 font-mono" title={session.query ?? undefined}>
        {session.query}
      </td>
      <td className="whitespace-nowrap py-1">
        <Button
          disabled={locked || !session.query}
          title={why}
          aria-label={`Cancel query of session ${session.id}`}
          onClick={() => {
            onEnd({ session, how: "cancel" });
          }}
        >
          Cancel query
        </Button>{" "}
        <Button
          variant="danger"
          disabled={locked}
          title={why}
          aria-label={`Terminate session ${session.id}`}
          onClick={() => {
            onEnd({ session, how: "terminate" });
          }}
        >
          Terminate
        </Button>
      </td>
    </tr>
  );
}
