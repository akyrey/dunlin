import { create } from "zustand";

import {
  type AppError,
  type NamespaceRef,
  type QueryResult,
  type StatementRange,
  queryCancel,
  queryExecute,
  queryExplain,
  queryExplainAnalyze,
  type PlanReport,
  sqlSplit,
  tabClose,
  tabNamespace,
  tabNamespaceSet,
  toAppError,
  type TransactionState,
  transactionFinish,
  transactionModeSet,
  transactionStatus,
} from "../../ipc";
import { useSchema } from "../schema/schemaStore";
import { useSessions } from "../sessions/sessionsStore";
import { useWorkspace, workspaceOf } from "../workspace/workspaceStore";
import { useCompletion } from "./completionStore";
import {
  type Confirmation,
  type Run,
  type RunMode,
  type Selection,
  type StatementRun,
  describeOutcome,
  plan,
  positionOf,
} from "./run";
import { currentSettings } from "../settings/settingsStore";

export const MAX_ROW_LIMIT = 100_000;

export type Shown = number | "messages" | "plan";

export type Explained = {
  sql: string;
  report: PlanReport | null;
  error: AppError | null;
  /** Explain analyze: the statement ran. */
  analyzed: boolean;
};

/** An explain analyze waiting for the user to accept running a dangerous statement. */
export type AnalyzeConfirmation = { sql: string; reason: string };

export type EditorTab = {
  tabId: string;
  sessionId: string;
  title: string;
  text: string;
  /** Bumped when the text is replaced from outside the editor, which remounts it. */
  revision: number;
  rowLimit: number;
  running: boolean;
  /** `Date.now()` when the running statement started, for the elapsed timer. */
  startedAt: number | null;
  run: Run | null;
  /** A problem before anything ran (nothing to run, split failed). */
  notice: AppError | null;
  confirmation: Confirmation | null;
  /** The result sub-tab shown: a statement index, the Messages log, or the plan. */
  shown: Shown;
  /** The last `EXPLAIN` (deferred feature 3). */
  explained: Explained | null;
  analyzeConfirmation: AnalyzeConfirmation | null;
  /** The saved query this tab was opened from or saved as; saving writes back to it. */
  savedQueryId: string | null;
  /** `sql_split` of `text`, cached per document (task 5.5). */
  split: { text: string; ranges: StatementRange[] } | null;
  /** Manual transaction mode, as the backend last reported it (deferred feature 2). */
  transaction: TransactionState;
  /** The database the tab runs in (D-046); `null` is the connection's own. */
  namespace: NamespaceRef | null;
  /** The backend has `namespace` for this tab; false for a restored tab until it runs. */
  namespaceApplied: boolean;
  /** Pinned tabs sit leftmost and are not closed by ⌘W or "Close others" (task 11.23). */
  pinned: boolean;
};

export type NewTab = {
  title?: string;
  text?: string;
  rowLimit?: number;
  savedQueryId?: string | null;
  namespace?: NamespaceRef | null;
  pinned?: boolean;
};

type EditorState = {
  tabs: Record<string, EditorTab>;
  /** Opens a new editor tab on the session and focuses it. Returns its id. */
  openTab: (sessionId: string, init?: NewTab) => string;
  setText: (tabId: string, text: string) => void;
  /** Adds text after what the tab holds (e.g. a statement from history). */
  insertText: (tabId: string, text: string) => void;
  /** Replaces the tab's text from outside the editor (e.g. restoring a version). */
  replaceText: (tabId: string, text: string) => void;
  rename: (tabId: string, title: string) => void;
  /** Pins or unpins the tab, moving it to the end of the pinned tabs or just after them. */
  setPinned: (tabId: string, pinned: boolean) => void;
  /** The tab now belongs to a saved query (and takes its name). */
  linkSaved: (tabId: string, savedQueryId: string, title: string) => void;
  setRowLimit: (tabId: string, rowLimit: number) => void;
  show: (tabId: string, shown: Shown) => void;
  /** Shows the plan of the selection, or of the statement under the cursor. Without `analyze`
   * nothing runs; with it the statement runs and the plan is measured (D-043). */
  explain: (tabId: string, selection: Selection, analyze?: boolean) => Promise<void>;
  /** Runs the explain analyze waiting in `analyzeConfirmation`, confirmed. */
  confirmAnalyze: (tabId: string) => Promise<void>;
  dismissAnalyze: (tabId: string) => void;
  /** Splits the tab's text unless the cached split is for the same text. */
  updateSplit: (tabId: string) => Promise<StatementRange[]>;
  run: (tabId: string, selection: Selection, mode: RunMode) => Promise<void>;
  /** Runs the statements waiting in the confirmation, with the dangerous ones confirmed. */
  confirm: (tabId: string) => Promise<void>;
  /** Shows the rows the `UPDATE` or `DELETE` at `head` would change, and how many, without
   * running it (task 11.21). The write's confirmation, if open, is dismissed. */
  previewAffected: (tabId: string, head: number) => Promise<void>;
  dismissConfirmation: (tabId: string) => void;
  cancel: (tabId: string) => Promise<void>;
  /** Runs one statement of the last run again, in place (after its rows were edited). */
  refreshStatement: (tabId: string, index: number) => Promise<void>;
  /** Switches between auto-commit and manual; rejects while a transaction is open. */
  setManual: (tabId: string, manual: boolean) => Promise<void>;
  /** Makes `namespace` the tab's database; rejects with the backend's error. */
  setNamespace: (tabId: string, namespace: NamespaceRef) => Promise<void>;
  /** Commits (`true`) or rolls back the open transaction. */
  finishTransaction: (tabId: string, commit: boolean) => Promise<void>;
  /** Closes the tab and its backend connection. */
  closeTab: (tabId: string) => Promise<void>;
  /** Moves the tab to another session (connection), keeping its text; its results, which came
   * from the old connection, are dropped. Does nothing while it runs or holds a transaction. */
  moveTab: (tabId: string, sessionId: string) => Promise<void>;
  /** Forgets every tab of a session the backend already closed. */
  dropSession: (sessionId: string) => void;
};

function nextTitle(tabs: EditorTab[]): string {
  const numbers = tabs
    .map((t) => /^Query (\d+)$/.exec(t.title)?.[1])
    .map(Number)
    .filter(Boolean);
  return `Query ${Math.max(0, ...numbers) + 1}`;
}

function noStatement(): AppError {
  return { code: "invalid_argument", message: "There is no statement to run" };
}

/** The result the tab's results panel shows, for the status bar. */
export function shownResult(tab: EditorTab | undefined): QueryResult | null {
  if (!tab?.run || typeof tab.shown !== "number") return null;
  return tab.run.statements[tab.shown]?.result ?? null;
}

/** The tab's session can switch databases per tab (MySQL). */
function switchesDatabases(sessionId: string): boolean {
  return Object.values(useSessions.getState().sessions).some(
    (s) => s.sessionId === sessionId && s.capabilities.multipleDatabases,
  );
}

export function tabsOf(state: { tabs: Record<string, EditorTab> }, sessionId: string): EditorTab[] {
  return Object.values(state.tabs).filter((t) => t.sessionId === sessionId);
}

export const useEditor = create<EditorState>()((set, get) => {
  const update = (
    tabId: string,
    patch: Partial<EditorTab> | ((tab: EditorTab) => Partial<EditorTab>),
  ) => {
    const tab = get().tabs[tabId];
    if (!tab) return;
    const change = typeof patch === "function" ? patch(tab) : patch;
    set({ tabs: { ...get().tabs, [tabId]: { ...tab, ...change } } });
  };
  const updateRun = (tabId: string, change: (run: Run) => Run) => {
    update(tabId, (tab) => (tab.run ? { run: change(tab.run) } : {}));
  };
  const setStatement = (tabId: string, index: number, patch: Partial<StatementRun>) => {
    updateRun(tabId, (run) => ({
      ...run,
      statements: run.statements.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  };
  const log = (tabId: string, level: "info" | "error", text: string) => {
    updateRun(tabId, (run) => ({
      ...run,
      messages: [...run.messages, { at: Date.now(), level, text }],
    }));
  };
  const skipFrom = (tabId: string, index: number, status: "skipped" | "cancelled") => {
    updateRun(tabId, (run) => ({
      ...run,
      statements: run.statements.map((s, i) =>
        i >= index && s.status === "pending" ? { ...s, status } : s,
      ),
    }));
  };
  const dropSessionTabs = (sessionId: string) => {
    set({
      tabs: Object.fromEntries(
        Object.entries(get().tabs).filter(([, t]) => t.sessionId !== sessionId),
      ),
    });
  };

  /** Runs one statement; returns false when the run must stop. */
  const runOne = async (tabId: string, index: number, confirmed: boolean): Promise<boolean> => {
    const tab = get().tabs[tabId];
    const statement = tab?.run?.statements[index];
    if (!tab || !statement) return false;
    if (tab.run?.cancelRequested) {
      skipFrom(tabId, index, "cancelled");
      log(tabId, "info", "Cancelled before the remaining statements ran");
      return false;
    }
    setStatement(tabId, index, { status: "running" });
    update(tabId, { startedAt: Date.now() });
    try {
      const result = await queryExecute({
        sessionId: tab.sessionId,
        tabId,
        sql: statement.sql,
        rowLimit: tab.rowLimit,
        confirmed: confirmed && statement.danger !== null ? true : undefined,
      });
      setStatement(tabId, index, { status: "done", result });
      log(tabId, "info", describeOutcome(index, result));
      if (result.statementClass === "ddl") {
        // The backend cleared its schema cache; show the change in the tree and autocomplete.
        void useSchema.getState().reload(tab.sessionId);
        void useCompletion.getState().reload(tab.sessionId);
      }
      return true;
    } catch (caught) {
      return failed(tabId, index, toAppError(caught));
    }
  };

  const failed = (tabId: string, index: number, error: AppError): boolean => {
    const tab = get().tabs[tabId];
    const statement = tab?.run?.statements[index];
    if (!tab || !statement) return false;
    if (error.code === "tunnel_lost") {
      // The backend closed the session; nothing in its tabs can run any more.
      useSessions.getState().markLost(tab.sessionId, error.message);
      dropSessionTabs(tab.sessionId);
      return false;
    }
    if (error.code === "confirmation_required") {
      // The backend found a danger the split did not report: ask, then resume here.
      const rest = (tab.run?.statements ?? [])
        .slice(index)
        .map((s, i) =>
          i === 0 ? { ...s, status: "pending" as const, danger: s.danger ?? error.message } : s,
        );
      setStatement(tabId, index, { status: "pending" });
      skipFrom(tabId, index + 1, "skipped");
      update(tabId, { confirmation: { statements: rest } });
      return false;
    }
    const position = positionOf(error);
    const status = error.code === "cancelled" ? "cancelled" : "failed";
    setStatement(tabId, index, {
      status,
      error,
      errorOffset: position === null ? null : statement.start + position,
    });
    log(tabId, "error", `Statement ${index + 1}: ${error.message}`);
    skipFrom(tabId, index + 1, status === "cancelled" ? "cancelled" : "skipped");
    return false;
  };

  /** Runs `statements` in order, stopping at the first error or a cancel. */
  /** Explains one statement into the tab; a dangerous explain analyze waits for confirmation. */
  const explainStatement = async (
    tabId: string,
    sql: string,
    analyze: boolean,
    confirmed: boolean,
  ) => {
    const tab = get().tabs[tabId];
    if (!tab || !(await applyNamespace(tabId))) return;
    update(tabId, { notice: null, running: true, startedAt: Date.now() });
    try {
      const report = analyze
        ? await queryExplainAnalyze({ sessionId: tab.sessionId, tabId, sql, confirmed })
        : await queryExplain(tab.sessionId, tabId, sql);
      update(tabId, { explained: { sql, report, error: null, analyzed: analyze } });
    } catch (caught) {
      const error = toAppError(caught);
      if (error.code === "confirmation_required") {
        update(tabId, { analyzeConfirmation: { sql, reason: error.message } });
        return;
      }
      update(tabId, { explained: { sql, report: null, error, analyzed: analyze } });
    } finally {
      update(tabId, { running: false, startedAt: null });
    }
    update(tabId, { shown: "plan" });
  };

  const execute = async (tabId: string, statements: StatementRun[], confirmed: boolean) => {
    if (!confirmed && statements.some((s) => s.danger !== null)) {
      update(tabId, { confirmation: { statements } });
      return;
    }
    if (!(await applyNamespace(tabId))) return;
    const plural = statements.length === 1 ? "statement" : "statements";
    update(tabId, {
      running: true,
      notice: null,
      confirmation: null,
      shown: 0,
      run: {
        statements,
        cancelRequested: false,
        messages: [
          { at: Date.now(), level: "info", text: `Running ${statements.length} ${plural}` },
        ],
      },
    });
    let last = 0;
    for (let index = 0; index < statements.length; index++) {
      last = index;
      if (!(await runOne(tabId, index, confirmed))) break;
    }
    update(tabId, { running: false, startedAt: null, shown: last });
    await Promise.all([syncTransaction(tabId), syncNamespace(tabId)]);
  };

  /** Sends a restored tab's database to the backend before it runs anything there. Returns
   * false, with the reason as the tab's notice, when that fails. */
  const applyNamespace = async (tabId: string): Promise<boolean> => {
    const tab = get().tabs[tabId];
    if (!tab?.namespace || tab.namespaceApplied) return true;
    try {
      await tabNamespaceSet(tab.sessionId, tabId, tab.namespace);
      update(tabId, { namespaceApplied: true });
      return true;
    } catch (caught) {
      const error = toAppError(caught);
      update(tabId, {
        notice: { ...error, message: `Can't use ${tab.namespace.schema ?? ""}: ${error.message}` },
      });
      return false;
    }
  };

  /** After a `USE`, shows the database the tab's connection is now in. */
  const syncNamespace = async (tabId: string) => {
    const tab = get().tabs[tabId];
    const ranUse = tab?.run?.statements.some((s) => s.result?.statementClass === "session");
    if (!tab || !ranUse || !switchesDatabases(tab.sessionId)) return;
    try {
      const namespace = await tabNamespace(tab.sessionId, tabId);
      update(tabId, { namespace, namespaceApplied: true });
    } catch {
      // The session is gone (closed or lost); its tabs are dropped elsewhere.
    }
  };

  /** Asks the backend: statements may have opened or ended a transaction, or lost it. */
  const syncTransaction = async (tabId: string) => {
    const tab = get().tabs[tabId];
    if (!tab) return;
    try {
      const transaction = await transactionStatus(tab.sessionId, tabId);
      update(tabId, { transaction });
    } catch {
      // The session is gone (closed or lost); its tabs are dropped elsewhere.
    }
  };

  /** Closes the tab's backend connection; a session already gone closed it too. */
  const releaseConnection = async (sessionId: string, tabId: string) => {
    try {
      await tabClose(sessionId, tabId);
    } catch (caught) {
      const error = toAppError(caught);
      if (error.code !== "not_found") {
        useSessions.setState({
          notice: `The tab's connection did not close cleanly: ${error.message}`,
        });
      }
    }
  };

  return {
    tabs: {},

    openTab: (sessionId, init = {}) => {
      const tabId = crypto.randomUUID();
      const tab: EditorTab = {
        tabId,
        sessionId,
        title: init.title ?? nextTitle(tabsOf(get(), sessionId)),
        text: init.text ?? "",
        revision: 0,
        rowLimit: init.rowLimit ?? currentSettings().defaultRowLimit,
        running: false,
        startedAt: null,
        run: null,
        notice: null,
        confirmation: null,
        shown: 0,
        split: null,
        savedQueryId: init.savedQueryId ?? null,
        transaction: { manual: false, open: false },
        explained: null,
        analyzeConfirmation: null,
        namespace: init.namespace ?? null,
        namespaceApplied: !init.namespace,
        pinned: init.pinned ?? false,
      };
      set({ tabs: { ...get().tabs, [tabId]: tab } });
      useWorkspace.getState().openEditor(sessionId, tabId);
      return tabId;
    },

    setText: (tabId, text) => {
      update(tabId, { text });
    },

    insertText: (tabId, text) => {
      update(tabId, (tab) => ({
        text: tab.text.trim() === "" ? text : `${tab.text.trimEnd()}\n\n${text}`,
        revision: tab.revision + 1,
      }));
    },

    replaceText: (tabId, text) => {
      // A new revision remounts the editor with the text.
      update(tabId, (tab) => ({ text, revision: tab.revision + 1 }));
    },

    rename: (tabId, title) => {
      const trimmed = title.trim();
      if (trimmed) update(tabId, { title: trimmed });
    },

    setPinned: (tabId, pinned) => {
      const tab = get().tabs[tabId];
      if (!tab) return;
      update(tabId, { pinned });
      const { views } = workspaceOf(useWorkspace.getState(), tab.sessionId);
      const otherPinned = views.filter((v) => v.key !== tabId && get().tabs[v.key]?.pinned).length;
      useWorkspace.getState().move(tab.sessionId, tabId, otherPinned);
    },

    linkSaved: (tabId, savedQueryId, title) => {
      update(tabId, { savedQueryId, title });
    },

    setRowLimit: (tabId, rowLimit) => {
      if (Number.isInteger(rowLimit) && rowLimit >= 1 && rowLimit <= MAX_ROW_LIMIT)
        update(tabId, { rowLimit });
    },

    show: (tabId, shown) => {
      update(tabId, { shown });
    },

    updateSplit: async (tabId) => {
      const tab = get().tabs[tabId];
      if (!tab) return [];
      if (tab.split?.text === tab.text) return tab.split.ranges;
      const ranges = await sqlSplit(tab.sessionId, tab.text);
      // Keep it only if the text did not change meanwhile.
      update(tabId, (current) =>
        current.text === tab.text ? { split: { text: tab.text, ranges } } : {},
      );
      return ranges;
    },

    refreshStatement: async (tabId, index) => {
      const tab = get().tabs[tabId];
      const statement = tab?.run?.statements[index];
      if (!tab || !statement || tab.running) return;
      try {
        const result = await queryExecute({
          sessionId: tab.sessionId,
          tabId,
          sql: statement.sql,
          rowLimit: tab.rowLimit,
        });
        setStatement(tabId, index, { status: "done", result, error: null });
      } catch (caught) {
        failed(tabId, index, toAppError(caught));
      }
    },

    explain: async (tabId, selection, analyze = false) => {
      const tab = get().tabs[tabId];
      if (!tab || tab.running) return;
      let statements: StatementRun[];
      try {
        const selected = selection.from !== selection.to;
        const ranges = selected ? [] : await get().updateSplit(tabId);
        const selectionRanges = selected
          ? await sqlSplit(tab.sessionId, tab.text.slice(selection.from, selection.to))
          : [];
        statements = plan(tab.text, selection, "statement", ranges, selectionRanges);
      } catch (caught) {
        update(tabId, { notice: toAppError(caught) });
        return;
      }
      const [statement, ...more] = statements;
      if (!statement || more.length > 0) {
        update(tabId, {
          notice: statement
            ? { code: "invalid_argument", message: "Select one statement to explain" }
            : noStatement(),
        });
        return;
      }
      await explainStatement(tabId, statement.sql, analyze, false);
    },

    confirmAnalyze: async (tabId) => {
      const pending = get().tabs[tabId]?.analyzeConfirmation;
      if (!pending) return;
      update(tabId, { analyzeConfirmation: null });
      await explainStatement(tabId, pending.sql, true, true);
    },

    dismissAnalyze: (tabId) => {
      update(tabId, { analyzeConfirmation: null });
    },

    setManual: async (tabId, manual) => {
      const tab = get().tabs[tabId];
      if (!tab) return;
      const transaction = await transactionModeSet(tab.sessionId, tabId, manual);
      update(tabId, { transaction });
    },

    setNamespace: async (tabId, namespace) => {
      const tab = get().tabs[tabId];
      if (!tab || tab.running) return;
      await tabNamespaceSet(tab.sessionId, tabId, namespace);
      update(tabId, { namespace, namespaceApplied: true, notice: null });
    },

    finishTransaction: async (tabId, commit) => {
      const tab = get().tabs[tabId];
      if (!tab || tab.running) return;
      try {
        const transaction = await transactionFinish(tab.sessionId, tabId, commit);
        update(tabId, { transaction });
        log(tabId, "info", commit ? "Committed" : "Rolled back");
      } catch (caught) {
        const error = toAppError(caught);
        update(tabId, { notice: error });
        await syncTransaction(tabId);
      }
    },

    run: async (tabId, selection, mode) => {
      const tab = get().tabs[tabId];
      if (!tab || tab.running) return;
      let statements: StatementRun[];
      try {
        const selected = selection.from !== selection.to;
        const ranges = selected ? [] : await get().updateSplit(tabId);
        const selectionRanges = selected
          ? await sqlSplit(tab.sessionId, tab.text.slice(selection.from, selection.to))
          : [];
        statements = plan(tab.text, selection, mode, ranges, selectionRanges);
      } catch (caught) {
        update(tabId, { notice: toAppError(caught) });
        return;
      }
      if (statements.length === 0) {
        update(tabId, { notice: noStatement() });
        return;
      }
      await execute(tabId, statements, false);
    },

    confirm: async (tabId) => {
      const pending = get().tabs[tabId]?.confirmation;
      if (!pending) return;
      await execute(tabId, pending.statements, true);
    },

    previewAffected: async (tabId, head) => {
      const tab = get().tabs[tabId];
      if (!tab || tab.running) return;
      let ranges: StatementRange[];
      try {
        ranges = await get().updateSplit(tabId);
      } catch (caught) {
        update(tabId, { notice: toAppError(caught) });
        return;
      }
      const [write] = plan(tab.text, { from: head, to: head, head }, "statement", ranges);
      const affected = write?.affected;
      if (!write || affected?.kind !== "select") {
        const message =
          affected?.kind === "refused"
            ? affected.reason
            : "Put the cursor in an UPDATE or DELETE to preview the rows it changes";
        update(tabId, { notice: { code: "invalid_argument", message } });
        return;
      }
      // The SELECTs sit at the write's place, so its highlight stays; they never run the write.
      const select = (sql: string): StatementRun => ({
        ...write,
        sql,
        danger: null,
        affected: null,
      });
      await execute(tabId, [select(affected.rows), select(affected.count)], false);
      update(tabId, { shown: 0 });
    },

    dismissConfirmation: (tabId) => {
      update(tabId, { confirmation: null });
    },

    cancel: async (tabId) => {
      const tab = get().tabs[tabId];
      if (!tab?.running) return;
      updateRun(tabId, (run) => ({ ...run, cancelRequested: true }));
      try {
        await queryCancel(tab.sessionId, tabId);
      } catch (caught) {
        update(tabId, { notice: toAppError(caught) });
      }
    },

    closeTab: async (tabId) => {
      const tab = get().tabs[tabId];
      if (!tab) return;
      set({ tabs: Object.fromEntries(Object.entries(get().tabs).filter(([k]) => k !== tabId)) });
      useWorkspace.getState().close(tab.sessionId, tabId);
      await releaseConnection(tab.sessionId, tabId);
    },

    moveTab: async (tabId, sessionId) => {
      const tab = get().tabs[tabId];
      if (!tab || tab.sessionId === sessionId || tab.running || tab.transaction.open) return;
      update(tabId, {
        sessionId,
        run: null,
        notice: null,
        confirmation: null,
        shown: 0,
        explained: null,
        split: null,
        transaction: { manual: false, open: false },
        namespace: null,
        namespaceApplied: true,
      });
      useWorkspace.getState().close(tab.sessionId, tabId);
      useWorkspace.getState().openEditor(sessionId, tabId);
      await releaseConnection(tab.sessionId, tabId);
    },

    dropSession: dropSessionTabs,
  };
});
