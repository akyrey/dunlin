/** One thin typed wrapper per backend command (docs/IPC.md). */
import type {
  HistoryExportArgs,
  SavedQueryVersion,
  Snippet,
  SnippetDraft,
  FilterPreset,
  FilterPresetDraft,
  Settings,
  SavedQuery,
  SavedQueryDraft,
  ExportDone,
  ExportProgress,
  ExportResultArgs,
  ExportTableArgs,
  ExportTextArgs,
  ApplyResult,
  ChangesArgs,
  SchemaEditArgs,
  SchemaEditPreview,
  SchemaEditResult,
  ConnectionDraft,
  ConnectionProfile,
  ConnectionSecrets,
  CellFullValueArgs,
  CompletionSchema,
  ConnectionTestResult,
  DriverInfo,
  HistoryEntry,
  HistoryListArgs,
  KnownHost,
  Namespace,
  NamespaceRef,
  ObjectSummary,
  SshKnownHostRemoveArgs,
  SshTrustHostArgs,
  QueryExecuteArgs,
  RowCount,
  QueryResult,
  SessionInfo,
  StatementRange,
  TableCountArgs,
  TableInfo,
  TablePage,
  TablePageArgs,
  TableRef,
  TableStats,
  TableSnippets,
  Value,
  TransactionState,
  PlanReport,
  QueryExplainAnalyzeArgs,
  QueryStats,
  ServerSession,
  ServerSessionEndArgs,
  SshConfigEntry,
  ImportReport,
  KeyContentIpc,
  KeyEdit,
  CsvPreview,
  ImportCsvArgs,
  ImportDone,
  ImportPreviewArgs,
  ImportProgress,
  ScanPage,
  UpdateInfo,
  UpdateProgress,
} from "./generated";
import { Channel } from "@tauri-apps/api/core";

import { call, callWith } from "./invoke";

export const driverList = (): Promise<DriverInfo[]> => call("driver_list");

export const connectionList = (): Promise<ConnectionProfile[]> => call("connection_list");

export const connectionSave = (
  profile: ConnectionDraft,
  secrets?: ConnectionSecrets,
): Promise<ConnectionProfile> => call("connection_save", { profile, secrets });

export const connectionDelete = (connectionId: string): Promise<void> =>
  call("connection_delete", { connectionId });

/** A copy listed after the original, with its own copy of the stored secrets. */
export const connectionDuplicate = (connectionId: string): Promise<ConnectionProfile> =>
  call("connection_duplicate", { connectionId });

/** `order` names every connection once; resolves with the reordered list. */
export const connectionReorder = (order: string[]): Promise<ConnectionProfile[]> =>
  call("connection_reorder", { order });

export const connectionTest = (
  profile: ConnectionDraft,
  secrets?: ConnectionSecrets,
): Promise<ConnectionTestResult> => call("connection_test", { profile, secrets });

export const sessionOpen = (connectionId: string): Promise<SessionInfo> =>
  call("session_open", { connectionId });

export const sessionClose = (sessionId: string): Promise<void> =>
  call("session_close", { sessionId });

/** Unlocks writes on a read-only connection for this session only, or locks them again. Both
 * reconnect; the unlock is never saved (task 11.22). */
export const sessionWritesSet = (sessionId: string, unlocked: boolean): Promise<SessionInfo> =>
  call("session_writes_set", { sessionId, unlocked });

export const sqlSplit = (sessionId: string, text: string): Promise<StatementRange[]> =>
  call("sql_split", { sessionId, text });

export const queryExecute = (args: QueryExecuteArgs): Promise<QueryResult> =>
  call("query_execute", args);

export const queryCancel = (sessionId: string, tabId: string): Promise<void> =>
  call("query_cancel", { sessionId, tabId });

/** Writes connection settings (all, or `ids`) to `path`; secrets are never written. */
export const connectionsExport = (path: string, ids?: string[]): Promise<number> =>
  call("connections_export", { path, ids });

/** Adds every valid connection of the file as a new one; the rest are listed as skipped. */
export const connectionsImport = (path: string): Promise<ImportReport> =>
  call("connections_import", { path });

/** One `SCAN` step over the keys matching `pattern` (key-value connections). */
export const kvScan = (
  sessionId: string,
  pattern: string,
  cursor?: string,
  count?: number,
): Promise<ScanPage> => call("kv_scan", { sessionId, pattern, cursor, count });

/** A key's type, TTL and content as a grid; `key` is the key's base64 `id`. */
export const kvRead = (sessionId: string, key: string, limit?: number): Promise<KeyContentIpc> =>
  call("kv_read", { sessionId, key, limit });

/**
 * One change to a key; `key` is its base64 `id`. With `preview`, only the commands it would run
 * come back; otherwise they run and come back.
 */
export const kvEdit = (
  sessionId: string,
  key: string,
  edit: KeyEdit,
  preview: boolean,
): Promise<string[]> => call("kv_edit", { sessionId, key, edit, preview });

/** Host aliases from `~/.ssh/config`, read now; nothing is stored. */
export const sshConfigHosts = (): Promise<SshConfigEntry[]> => call("ssh_config_hosts");

/** The plan for one statement on the tab's connection; the statement is not run. */
export const queryExplain = (sessionId: string, tabId: string, sql: string): Promise<PlanReport> =>
  call("query_explain", { sessionId, tabId, sql });

/** Runs the statement to measure its plan (D-043); fails with `confirmation_required` for a
 * dangerous one unless `confirmed`. */
export const queryExplainAnalyze = (args: QueryExplainAnalyzeArgs): Promise<PlanReport> =>
  call("query_explain_analyze", args);

/** The tab's transaction mode and whether a transaction is open. */
/** Makes `namespace` the tab's database: its connection runs `USE` now and after reconnects. */
export const tabNamespaceSet = (
  sessionId: string,
  tabId: string,
  namespace: NamespaceRef,
): Promise<void> => call("tab_namespace_set", { sessionId, tabId, namespace });

/** The tab's current database, which a `USE` statement it ran may have changed. */
export const tabNamespace = (sessionId: string, tabId: string): Promise<NamespaceRef | null> =>
  call("tab_namespace", { sessionId, tabId });

export const transactionStatus = (sessionId: string, tabId: string): Promise<TransactionState> =>
  call("transaction_status", { sessionId, tabId });

/** Auto-commit (`false`) or manual transactions; refused while a transaction is open. */
export const transactionModeSet = (
  sessionId: string,
  tabId: string,
  manual: boolean,
): Promise<TransactionState> => call("transaction_mode_set", { sessionId, tabId, manual });

/** Commits (`true`) or rolls back the tab's open transaction. */
export const transactionFinish = (
  sessionId: string,
  tabId: string,
  commit: boolean,
): Promise<TransactionState> => call("transaction_finish", { sessionId, tabId, commit });

export const sshTrustHost = (args: SshTrustHostArgs): Promise<void> => call("ssh_trust_host", args);

export const sshKnownHostsList = (): Promise<KnownHost[]> => call("ssh_known_hosts_list");

export const sshKnownHostRemove = (args: SshKnownHostRemoveArgs): Promise<void> =>
  call("ssh_known_host_remove", args);

export const tabClose = (sessionId: string, tabId: string): Promise<void> =>
  call("tab_close", { sessionId, tabId });

export const schemaNamespaces = (sessionId: string): Promise<Namespace[]> =>
  call("schema_namespaces", { sessionId });

export const schemaObjects = (
  sessionId: string,
  namespace: NamespaceRef,
): Promise<ObjectSummary[]> => call("schema_objects", { sessionId, namespace });

export const schemaCompletion = (
  sessionId: string,
  namespace: NamespaceRef,
): Promise<CompletionSchema> => call("schema_completion", { sessionId, namespace });

export const schemaTable = (sessionId: string, table: TableRef): Promise<TableInfo> =>
  call("schema_table", { sessionId, table });

export const schemaTableDdl = (sessionId: string, table: TableRef): Promise<string> =>
  call("schema_table_ddl", { sessionId, table });

export const sessionQueryStats = (sessionId: string): Promise<QueryStats> =>
  call("session_query_stats", { sessionId });

/** Everyone connected to the server (task 11.20); Dunlin's own connections are marked `own`. */
export const serverSessions = (sessionId: string): Promise<ServerSession[]> =>
  call("server_sessions", { sessionId });

/** Cancels another session's running statement, or ends that session. */
export const serverSessionEnd = (args: ServerSessionEndArgs): Promise<void> =>
  call("server_session_end", args);

export const schemaTableStats = (sessionId: string, table: TableRef): Promise<TableStats> =>
  call("schema_table_stats", { sessionId, table });

export const schemaSnippets = (sessionId: string, table: TableRef): Promise<TableSnippets> =>
  call("schema_snippets", { sessionId, table });

/** Clears the session's metadata cache; callers then reload what they show. */
export const schemaRefresh = (sessionId: string): Promise<void> =>
  call("schema_refresh", { sessionId });

export const historyList = (args: HistoryListArgs): Promise<HistoryEntry[]> =>
  call("history_list", args);

/** Writes the filtered history to `path`; resolves with how many statements were written. */
export const historyExport = (args: HistoryExportArgs): Promise<number> =>
  call("history_export", args);

export const historyClear = (connectionId: string): Promise<void> =>
  call("history_clear", { connectionId });

export const tablePage = (args: TablePageArgs): Promise<TablePage> => call("table_page", args);

export const tableCount = (args: TableCountArgs): Promise<RowCount> => call("table_count", args);

export const cellFullValue = (args: CellFullValueArgs): Promise<Value> =>
  call("cell_full_value", args);

export const changesPreview = (args: ChangesArgs): Promise<string[]> =>
  call("changes_preview", args);

export const changesApply = (args: ChangesArgs): Promise<ApplyResult> =>
  call("changes_apply", args);

export const schemaEditPreview = (args: SchemaEditArgs): Promise<SchemaEditPreview> =>
  call("schema_edit_preview", args);

/** Fails with `confirmation_required` for a destructive plan unless `confirmed`. */
export const schemaEditApply = (args: SchemaEditArgs): Promise<SchemaEditResult> =>
  call("schema_edit_apply", args);

export const exportText = (args: ExportTextArgs): Promise<string> => call("export_text", args);

export const exportResult = (args: ExportResultArgs): Promise<ExportDone> =>
  call("export_result", args);

/** Streams a whole table to a file; `onProgress` receives the rows written so far. */
export function exportTable(
  args: ExportTableArgs,
  onProgress: (rows: number) => void,
): Promise<ExportDone> {
  const channel = new Channel<ExportProgress>();
  channel.onmessage = (progress) => {
    onProgress(Number(progress.rowsWritten));
  };
  return callWith("export_table", args, { onProgress: channel });
}

/** The header (or generated names) and first records of a CSV file. */
export const importPreview = (args: ImportPreviewArgs): Promise<CsvPreview> =>
  call("import_preview", args);

/**
 * Inserts every record of a CSV file in one transaction on the connection `args.importId`;
 * `query_cancel` with that id stops it and rolls back.
 */
export function importCsv(
  args: ImportCsvArgs,
  onProgress: (rows: number) => void,
): Promise<ImportDone> {
  const channel = new Channel<ImportProgress>();
  channel.onmessage = (progress) => {
    onProgress(Number(progress.rowsInserted));
  };
  return callWith("import_csv", args, { onProgress: channel });
}

export const savedQueryList = (): Promise<SavedQuery[]> => call("saved_query_list");

export const savedQuerySave = (query: SavedQueryDraft): Promise<SavedQuery> =>
  call("saved_query_save", { query });

export const savedQueryDelete = (id: string): Promise<void> => call("saved_query_delete", { id });

/** The query's earlier texts, newest first. */
export const savedQueryVersions = (id: string): Promise<SavedQueryVersion[]> =>
  call("saved_query_versions", { id });

export const snippetList = (): Promise<Snippet[]> => call("snippet_list");

export const snippetSave = (snippet: SnippetDraft): Promise<Snippet> =>
  call("snippet_save", { snippet });

export const snippetDelete = (id: string): Promise<void> => call("snippet_delete", { id });

export const filterPresetList = (connectionId: string, tableKey: string): Promise<FilterPreset[]> =>
  call("filter_preset_list", { connectionId, tableKey });

export const filterPresetSave = (preset: FilterPresetDraft): Promise<FilterPreset> =>
  call("filter_preset_save", { preset });

export const filterPresetDelete = (id: string): Promise<void> =>
  call("filter_preset_delete", { id });

export const settingsGet = (): Promise<Settings> => call("settings_get");

/** Reports the first usable window; resolves with the cold start time in milliseconds. */
export const appReady = (): Promise<number> => call("app_ready");

export const settingsSet = (settings: Settings): Promise<Settings> =>
  call("settings_set", { settings });

/** The folder the backend writes its log files to. */
export const logsDir = (): Promise<string> => call("logs_dir");

/** A newer version from the release server, or `null` when up to date (D-036). */
export const updateCheck = (): Promise<UpdateInfo | null> => call("update_check");

/** Downloads, verifies and installs the update `updateCheck` found, then restarts the app:
 * on success the promise never settles. */
export function updateInstall(onProgress: (progress: UpdateProgress) => void): Promise<void> {
  const channel = new Channel<UpdateProgress>();
  channel.onmessage = onProgress;
  return callWith("update_install", {}, { onProgress: channel });
}
