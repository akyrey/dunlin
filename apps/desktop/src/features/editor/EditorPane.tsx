import { toast, Button, ConfirmDialog } from "@roost/ui";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  type ConnectionProfile,
  type SessionInfo,
  type StatementRange,
  toAppError,
} from "../../ipc";
import { type Span, statementAt } from "../../lib/text";
import { HistoryPanel } from "../history/HistoryPanel";
import { SaveQueryDialog } from "../saved/SaveQueryDialog";
import { useSavedQueries } from "../saved/savedQueriesStore";
import { DangerDialog } from "./DangerDialog";
import { ElapsedTimer } from "./ElapsedTimer";
import { shortcutLabel } from "../shortcuts/registry";
import { ResultPanel } from "./ResultPanel";
import { TransactionControls } from "./TransactionControls";
import { RowLimitSelect } from "./RowLimitSelect";
import { ConnectionSelect } from "./ConnectionSelect";
import { DatabaseSelect } from "./DatabaseSelect";
import type { EditorHandle } from "./SqlEditor";
import { LazySqlEditor as SqlEditor } from "./lazy";
import { useCompletion } from "./completionStore";
import { type EditorTab, useEditor } from "./editorStore";
import { progress, type RunMode, type Selection } from "./run";
import { useEdits } from "../edit/editStore";

/** How long typing pauses before the text is split again (task 5.5). */
const SPLIT_DELAY_MS = 250;

type Props = { tabId: string; session: SessionInfo; profile: ConnectionProfile | null };

/** The failing statement's error, underlined while the text is still what ran. */
function errorSpan(tab: EditorTab): Span | null {
  const failed = tab.run?.statements.find((s) => s.status === "failed");
  if (!failed || tab.text.slice(failed.start, failed.end) !== failed.sql) return null;
  if (failed.errorOffset === null) return { start: failed.start, end: failed.end };
  const rest = tab.text.slice(failed.errorOffset, failed.end);
  const word = /^\S+/.exec(rest)?.[0].length ?? 1;
  return { start: failed.errorOffset, end: Math.min(failed.end, failed.errorOffset + word) };
}

/** Whether the statement at `head` can be previewed, and the button's tooltip saying why. */
function previewState(
  ranges: StatementRange[] | null,
  head: number,
): { enabled: boolean; title: string } {
  const affected = ranges ? statementAt(ranges, head)?.affected : null;
  if (affected?.kind === "select") {
    return {
      enabled: true,
      title: "Show the rows the UPDATE or DELETE under the cursor would change, without running it",
    };
  }
  return {
    enabled: false,
    title:
      affected?.reason ?? "Put the cursor in an UPDATE or DELETE to preview the rows it changes",
  };
}

export function EditorPane({ tabId, session, profile }: Props) {
  const tab = useEditor((state) => state.tabs[tabId]);
  const completion = useCompletion((state) => state.completions[session.sessionId]);
  const actions = useEditor.getState();
  const editor = useRef<EditorHandle | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Pending edits of the result are lost if it is replaced or hidden: ask first. */
  const pendingEdits = useEdits((s) => s.pending[tabId]?.count ?? 0);
  const [discardThen, setDiscardThen] = useState<(() => void) | null>(null);
  /** The cursor's offset, for the statement "Preview affected rows" would use. */
  const [head, setHead] = useState(0);
  const text = tab?.text;

  useEffect(() => {
    if (text === undefined) return;
    const timer = setTimeout(() => {
      useEditor
        .getState()
        .updateSplit(tabId)
        .catch(() => {
          // The highlight is a hint; running reports split errors where it matters.
        });
    }, SPLIT_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [tabId, text]);

  const ranges = tab?.split?.text === tab?.text ? (tab?.split?.ranges ?? null) : null;
  const errorRange = useMemo(() => (tab ? errorSpan(tab) : null), [tab]);
  if (!tab) return null;

  const guardEdits = (action: () => void) => {
    if (pendingEdits > 0) setDiscardThen(() => action);
    else action();
  };
  const runWith = (selection: Selection, mode: RunMode) => {
    guardEdits(() => void actions.run(tabId, selection, mode));
  };
  const run = (mode: RunMode) => {
    runWith(editor.current?.selection() ?? { from: 0, to: 0, head: 0 }, mode);
  };
  const steps = tab.run ? progress(tab.run) : null;
  const preview = previewState(ranges, head);
  const previewAt = (at: number) => {
    guardEdits(() => void actions.previewAffected(tabId, at));
  };

  /** ⌘S: back to the tab's saved query, or a new one. */
  const save = async () => {
    setSaveError(null);
    const linked = tab.savedQueryId
      ? useSavedQueries.getState().queries.find((q) => q.id === tab.savedQueryId)
      : undefined;
    if (!linked) {
      setSaving(true);
      return;
    }
    try {
      await useSavedQueries.getState().save({ ...linked, sql: tab.text });
      toast.success(`Saved ${linked.name}`);
    } catch (caught) {
      setSaveError(toAppError(caught).message);
    }
  };

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
          <Button
            variant="primary"
            disabled={tab.running}
            title="Run the selection or the statement under the cursor (⌘↵)"
            onClick={() => {
              run("statement");
            }}
          >
            {tab.running ? "Running…" : "Run"}
          </Button>
          <Button
            disabled={tab.running}
            title="Run every statement, stopping at the first error (⇧⌘↵)"
            onClick={() => {
              run("script");
            }}
          >
            Run script
          </Button>
          {session.capabilities.explain && (
            <Button
              disabled={tab.running}
              title={`Show the plan of the selection or the statement under the cursor, without running it (${shortcutLabel("explain")})`}
              onClick={() => {
                const selection = editor.current?.selection() ?? { from: 0, to: 0, head: 0 };
                guardEdits(() => void actions.explain(tabId, selection));
              }}
            >
              Explain
            </Button>
          )}
          {session.capabilities.explainAnalyze && (
            <Button
              disabled={tab.running}
              title={
                session.capabilities.explainAnalyzeWrites
                  ? "Run the statement and show its measured plan; a change is rolled back afterwards"
                  : "Run the query and show its measured plan (queries only on this database)"
              }
              onClick={() => {
                const selection = editor.current?.selection() ?? { from: 0, to: 0, head: 0 };
                guardEdits(() => void actions.explain(tabId, selection, true));
              }}
            >
              Explain analyze
            </Button>
          )}
          {!session.capabilities.keyValue && (
            <Button
              disabled={tab.running || !preview.enabled}
              title={preview.title}
              onClick={() => {
                previewAt(head);
              }}
            >
              Preview rows
            </Button>
          )}
          {!session.capabilities.keyValue && (
            <Button
              variant="ghost"
              title={`Format the selection, or the whole script (${shortcutLabel("format-sql")})`}
              onClick={() => editor.current?.format()}
            >
              Format
            </Button>
          )}
          {tab.running && session.capabilities.cancel && (
            <Button
              variant="danger"
              title="Cancel (Esc)"
              onClick={() => void actions.cancel(tabId)}
            >
              Cancel
            </Button>
          )}
          {tab.running && steps && steps.total > 1 && (
            <span role="status" aria-label="Progress" className="text-xs text-zinc-400">
              {Math.min(steps.done + 1, steps.total)} / {steps.total}
            </span>
          )}
          {tab.running && tab.startedAt !== null && <ElapsedTimer startedAt={tab.startedAt} />}
          <span className="ml-auto flex items-center gap-3">
            <ConnectionSelect
              tabId={tabId}
              connectionId={session.connectionId}
              disabled={tab.running || tab.transaction.open}
              guard={guardEdits}
            />
            {session.capabilities.multipleDatabases && (
              <DatabaseSelect
                tabId={tabId}
                sessionId={session.sessionId}
                current={tab.namespace ?? session.defaultNamespace}
                disabled={tab.running || tab.transaction.open}
              />
            )}
            {!session.capabilities.keyValue && <TransactionControls tab={tab} />}
            <RowLimitSelect
              key={tab.rowLimit}
              value={tab.rowLimit}
              onChange={(limit) => {
                actions.setRowLimit(tabId, limit);
              }}
            />
            {saveError && (
              <span role="alert" className="text-xs text-rose-300">
                {saveError}
              </span>
            )}
            <Button
              variant="ghost"
              title="Save the SQL as a named query (⌘S)"
              onClick={() => void save()}
            >
              {tab.savedQueryId ? "Save" : "Save as…"}
            </Button>
            <Button
              variant="ghost"
              aria-pressed={showHistory}
              onClick={() => {
                setShowHistory((shown) => !shown);
              }}
            >
              History
            </Button>
          </span>
        </div>
        {completion?.error && (
          <p className="border-b border-zinc-800 px-3 py-0.5 text-[11px] text-amber-400">
            Autocomplete has keywords only: {completion.error.message}
          </p>
        )}
        <div className="min-h-0 flex-[3] border-b border-zinc-800">
          <SqlEditor
            key={`${tabId}:${String(tab.revision)}`}
            handleRef={editor}
            initialText={tab.text}
            driver={session.driver}
            connectionId={session.connectionId}
            completion={completion}
            ranges={ranges}
            errorRange={errorRange}
            running={tab.running}
            onChange={(next) => {
              actions.setText(tabId, next);
            }}
            onRun={runWith}
            onExplain={
              session.capabilities.explain
                ? (selection) => {
                    guardEdits(() => void actions.explain(tabId, selection));
                  }
                : undefined
            }
            onCancel={() => void actions.cancel(tabId)}
            onSave={() => void save()}
            onFormatError={(message) => {
              toast.error(`Can't format: ${message}`);
            }}
            onCursor={setHead}
          />
        </div>
        <section aria-label="Results" className="min-h-0 flex-[2]" tabIndex={-1} data-results>
          <ResultPanel
            tab={tab}
            editing={
              profile && !tab.transaction.manual
                ? {
                    profile,
                    readOnly: session.readOnly,
                    onApplied: () => void actions.refreshStatement(tabId, 0),
                  }
                : undefined
            }
            onShow={(shown) => {
              guardEdits(() => {
                actions.show(tabId, shown);
              });
            }}
            onJumpTo={(offset) => editor.current?.focusAt(offset)}
          />
        </section>
      </div>
      {showHistory && profile && (
        <HistoryPanel
          connectionId={profile.id}
          connectionName={profile.name}
          onInsert={(statement) => {
            actions.insertText(tabId, statement);
          }}
          onOpen={(statement) => {
            actions.openTab(session.sessionId, { text: statement });
          }}
          onClose={() => {
            setShowHistory(false);
          }}
        />
      )}
      {discardThen && (
        <ConfirmDialog
          title="Discard unapplied changes?"
          message="The result has edits that were not applied. Running again or switching results discards them; nothing was written to the database."
          confirmLabel="Discard"
          onConfirm={() => {
            const action = discardThen;
            setDiscardThen(null);
            useEdits.getState().setPending(tabId, session.sessionId, 0);
            action();
          }}
          onCancel={() => {
            setDiscardThen(null);
          }}
        />
      )}
      {saving && (
        <SaveQueryDialog
          initialName={tab.title}
          connectionName={profile?.name ?? "this connection"}
          onSave={async (name, everywhere) => {
            const saved = await useSavedQueries.getState().save({
              id: null,
              connectionId: everywhere ? null : (profile?.id ?? null),
              name,
              sql: tab.text,
            });
            actions.linkSaved(tabId, saved.id, saved.name);
            setSaving(false);
            toast.success(`Saved ${saved.name}`);
          }}
          onCancel={() => {
            setSaving(false);
          }}
        />
      )}
      {tab.analyzeConfirmation && (
        <ConfirmDialog
          title="Run this statement to measure it?"
          message={`${tab.analyzeConfirmation.reason}. Explain analyze runs the statement; a change is rolled back afterwards, but it holds its locks while it runs.`}
          detail={tab.analyzeConfirmation.sql}
          confirmLabel="Run and measure"
          onConfirm={() => void actions.confirmAnalyze(tabId)}
          onCancel={() => {
            actions.dismissAnalyze(tabId);
          }}
        />
      )}
      {tab.confirmation && (
        <DangerDialog
          confirmation={tab.confirmation}
          connectionName={profile?.name ?? "this connection"}
          connectionColor={profile?.color ?? null}
          onConfirm={() => void actions.confirm(tabId)}
          onPreview={(start) => {
            previewAt(start);
          }}
          onCancel={() => {
            actions.dismissConfirmation(tabId);
          }}
        />
      )}
    </div>
  );
}
