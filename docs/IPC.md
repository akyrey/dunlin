# IPC contract

The frontend talks to the backend only through Tauri commands. This document is the contract; each phase adds the commands it needs.

## Conventions

- Command names are `snake_case`, prefixed by area: `connection_*`, `session_*`, `query_*`, `schema_*`, `table_*`, `changes_*`, `history_*`, `saved_query_*`, `snippet_*`, `filter_preset_*`, `export_*`, `ssh_*`, `settings_*`.
- Every command takes one argument object and returns `Result<T, AppError>`. On the frontend that is a promise that resolves with `T` or rejects with `AppError`. On the Rust side the object is a single `args` parameter (`invoke("sql_split", { args: { sessionId, text } })`); the wrappers in `src/ipc/` hide the envelope.
- Argument and return types are Rust structs deriving `serde` and `ts-rs`'s `TS`. TypeScript types are generated into `apps/desktop/src/ipc/generated/` and committed; a test fails if they are stale.
- `apps/desktop/src/ipc/` holds one thin typed wrapper per command. Components and stores import from there and never call `invoke` directly.
- IDs (`ConnectionId`, `SessionId`, `TabId`) are UUID strings.
- Database values use the wire format in [DRIVER_API.md](DRIVER_API.md#wire-format).
- `query_execute` refuses text containing more than one statement (`invalid_argument`): safeguards classify one statement, and MySQL would otherwise run a whole script sent at once.
- A tab connection that reports `connection_lost` is dropped; the next `query_execute` on that tab reconnects. Statements are never re-run automatically.
- Text offsets (`StatementRange`, error `position`) are UTF-16 code units, as JavaScript and CodeMirror count. An error position is relative to the statement that was sent.
- Regenerate types with `pnpm --dir apps/desktop gen:types`; `cargo test -p dunlin bindings` fails if they are stale.

## Error shape

```ts
type AppError = {
  code: string;        // stable, snake_case: "auth", "syntax", "cancelled", "query_timed_out",
                       // "connection_lost",
                       // "tunnel_lost", "ssh_host_key_unknown", "ssh_host_key_changed",
                       // "read_only", "confirmation_required", "row_count_mismatch", "not_found",
                       // "invalid_argument", "unsupported", "store_too_new", "update_failed",
                       // "internal", ...
  message: string;     // safe to show to the user
  detail?: unknown;    // code-specific, e.g. { position: 42 } or { host, port, fingerprint }
};
```

Two codes drive UI flows rather than error toasts:

- `ssh_host_key_unknown`: show the fingerprint (`detail: { host, port, algorithm, fingerprint }`); on accept call `ssh_trust_host`, then retry `session_open`.
- `ssh_host_key_changed`: shown as an error with no way to proceed; the user removes the old key in Settings (or their `~/.ssh/known_hosts`) deliberately.
- `tunnel_lost`: the backend has closed the session; the frontend forgets it and offers to reopen.

Errors from `session_open` and `connection_test` carry `detail.stage`: `ssh_connect`, `host_key`, `ssh_auth`, `forward`, `db_connect` or `db_auth`.
- `confirmation_required`: show the reason from `detail`; on accept retry `query_execute` with `confirmed: true`.

## Commands

| Command | Arguments | Returns | Phase |
|---|---|---|---|
| `driver_list` | none | `DriverInfo[]` (kind, label, capabilities, option fields) | 1 |
| `connection_list` | none | `ConnectionProfile[]` (no secrets), in the user's order; `folder` groups them in the sidebar | 1 |
| `connection_save` | `{ profile, secrets? }` | `ConnectionProfile` | 1 (`secrets` from 2) |
| `connection_delete` | `{ connectionId }` | none | 1 |
| `connection_duplicate` | `{ connectionId }` | `ConnectionProfile`: a copy named "<name> copy", listed after the original, with its own copy of the keychain secrets | 8 |
| `connection_reorder` | `{ order }`: every connection id once | `ConnectionProfile[]` in the new order; a partial or stale list is `invalid_argument` | 8 |
| `connection_test` | `{ profile, secrets? }` | `{ serverVersion, latencyMs }` | 1 (`secrets` from 2) |
| `session_open` | `{ connectionId }` | `SessionInfo` (sessionId, connectionId, driver, capabilities, readOnly, defaultNamespace) | 1 |
| `session_writes_set` | `{ sessionId, unlocked }` | `SessionInfo` of the session reopened under the same id with the other guard: `unlocked` drops the read-only guard of a read-only connection for this session only, `false` restores it. Nothing is saved. `invalid_argument` when the profile is not read-only, a statement is running or a manual transaction is open; a failed reconnect leaves the session as it was | 11 |
| `session_close` | `{ sessionId }` | none | 1 |
| `sql_split` | `{ sessionId, text }` | `StatementRange[]` (UTF-16 start/end, `danger`: why it needs confirmation, or null, and `affected`: for an `UPDATE` or `DELETE`, `{ kind: "select", rows, count }` with the `SELECT`s of the rows it changes, or `{ kind: "refused", reason }`; null for other statements; 11) | 1 |
| `query_execute` | `{ sessionId, tabId, sql, rowLimit (1..=100000), confirmed? }` | `QueryResult`; `source` names the table when the statement is a plain single-table `SELECT` (see D-027) | 1 |
| `connections_export` | `{ path, ids? }` | number written: a JSON file `{ format: "dunlin-connections", version: 1, connections: ConnectionDraft[] }` without ids or secrets | after v1 |
| `connections_import` | `{ path }` | `ImportReport { imported: ConnectionProfile[], skipped: string[] }`: every valid entry becomes a new connection; invalid ones are listed as `name: reason`; another format or a newer version is `invalid_argument` | after v1 |
| `kv_scan` | `{ sessionId, pattern?, cursor?, count? }` | `ScanPage { keys: { key: { name, id }, keyType }[], cursor }`: one `SCAN` step (default 200) on the metadata connection; `cursor` is `null` when complete; `id` is the key's bytes in base64. Key-value connections only (`unsupported` otherwise) | after v1 |
| `kv_read` | `{ sessionId, key, limit? }` | `KeyContentIpc { key, keyType, ttlMs, length, columns, rows, truncated }`: a string as one cell (up to 1 MiB), a hash `field`/`value`, a list `index`/`value`, a set `member`, a sorted set `member`/`score`, a stream `id`/`fields`; at most `limit` (default 1000, max 10000) elements; `not_found` when the key is gone | after v1 |
| `kv_edit` | `{ sessionId, key, edit: KeyEdit, preview }` | `string[]`: the commands one edit runs, as console text. `KeyEdit` is tagged by `kind`: `set_string` (`SET … KEEPTTL`), `hash_set`/`hash_delete`, `list_set`/`list_push`/`list_remove` (first match), `set_add`/`set_remove`, `zset_add`/`zset_remove`, `expire` (`ttl_ms` > 0, or `null` to persist), `rename` (`RENAMENX`), `delete`. With `preview` nothing runs; otherwise the commands run on the metadata connection. Refused on read-only connections unless previewing; `not_found` when the key or list value is gone or the new name is taken; `invalid_argument` for a bad score, TTL or name | after v1 |
| `ssh_config_hosts` | none | `SshConfigEntry[]`: each concrete alias of `~/.ssh/config` with `hostName`, `user`, `port`, `identityFile` (`~` expanded) and the first `proxyJump` hop; empty without the file; read when asked, never stored | after v1 |
| `query_explain` | `{ sessionId, tabId, sql }` | `PlanReport` (`plan`, `measured: false`, `totalMs: null`, `hints`) on the tab's connection; plain `EXPLAIN`, so nothing runs, also on read-only connections | after v1 |
| `query_explain_analyze` | `{ sessionId, tabId, sql, confirmed? }` | `PlanReport` with measured numbers (D-043): the statement runs; queries and data changes only; a change runs in a transaction that is rolled back, only where `explainAnalyzeWrites`, never in a manual transaction; `confirmation_required` for a dangerous statement | 10 |
| `transaction_status` | `{ sessionId, tabId }` | `TransactionState` `{ manual, open }` | after v1 |
| `transaction_mode_set` | `{ sessionId, tabId, manual }` | `TransactionState`; leaving manual mode with a transaction open is `invalid_argument` | after v1 |
| `transaction_finish` | `{ sessionId, tabId, commit }` | `TransactionState`: `COMMIT` or `ROLLBACK` of the open transaction, nothing without one | after v1 |
| `query_cancel` | `{ sessionId, tabId }` | none (no-op when the tab is idle) | 2 |
| `server_sessions` | `{ sessionId }` | `ServerSession[]` (id, user, database, client, state, seconds in the current state, query, `own`) from `pg_stat_activity` or `PROCESSLIST` on the metadata connection; `own` marks this app session's connections. Only with `capabilities.serverSessions` (`unsupported` otherwise) | 11 |
| `server_session_end` | `{ sessionId, serverSessionId, how: "cancel" \| "terminate" }` | none: cancels the session's running statement or disconnects it. `read_only` on a read-only connection; `invalid_argument` for one of the app's own sessions or an id that is not a number; `driver` when the session no longer exists | 11 |
| `tab_close` | `{ sessionId, tabId }` | none | 1 |
| `tab_namespace_set` | `{ sessionId, tabId, namespace: NamespaceRef }` | none: the tab's connection runs `USE`, and again whenever it reconnects (D-046). `invalid_argument` without `capabilities.multipleDatabases` | after v1 |
| `tab_namespace` | `{ sessionId, tabId }` | `NamespaceRef \| null`: the tab's current database, as its connection reports it (a `USE` it ran counts); without a connection, its choice or the profile's database | after v1 |
| `ssh_trust_host` | `{ host, port, algorithm, fingerprint }` | none (refused if a different key is trusted for that host, port and algorithm) | 3 |
| `ssh_known_hosts_list` | none | `KnownHost[]` | 3 |
| `ssh_known_host_remove` | `{ host, port, algorithm }` | none | 3 |
| `schema_namespaces` | `{ sessionId }` | `Namespace[]` | 4 |
| `schema_objects` | `{ sessionId, namespace }` | `ObjectSummary[]` | 4 |
| `schema_table` | `{ sessionId, table }` | `TableInfo` | 4 |
| `schema_table_ddl` | `{ sessionId, table }` | `string` | 4 |
| `schema_refresh` | `{ sessionId }` | none (clears the session's metadata cache) | 4 |
| `schema_snippets` | `{ sessionId, table }` | `TableSnippets` (`qualifiedName`, `select`), quoted for the dialect | 4 |
| `schema_completion` | `{ sessionId, namespace }` | `CompletionSchema` (cached with the other `schema_*` results) | 5 |
| `history_list` | `{ connectionId, search?, limit (1..=500), before?, minDurationMs?, searchErrors? }` | `HistoryEntry[]`, newest first; `before` is the last id of the previous page; with `searchErrors` the search also matches the error message (11) | 5 |
| `history_export` | `{ connectionId, search?, minDurationMs?, searchErrors?, utcOffsetMinutes, path }` | the number of statements written: every entry the filters keep, oldest first, each after a `-- 2026-12-15 10:42:03 · 120 ms · ok` comment and ending in `;`. The file is written beside `path` and renamed into place | 11 |
| `history_clear` | `{ connectionId }` | none | 5 |
| `table_page` | `{ sessionId, viewId, table, filter?, key?, sort, limit (1..=10000), offset, after? }` | `TablePage` (columns, rows, hasMore, cursor, elapsedMs). `cursor` holds the last row's order values when another page follows and the order can seek (row key, no nullable order column); passing it back as `after` starts the next page after that row instead of at `offset` (D-033) | 6 |
| `table_count` | `{ sessionId, viewId, table, filter?, key?, exact }` | `RowCount` (`exact`, `estimate` or `unknown`; rows as a string) | 6 |
| `cell_full_value` | `{ sessionId, viewId, table, key, column }` | `Value`, untruncated; `unsupported` without a row key | 6 |
| `changes_preview` | `{ sessionId, viewId, table, operations }` | `string[]`: the statements Apply runs, with literals, in order | 7 |
| `changes_apply` | `{ sessionId, viewId, table, operations }` | `ApplyResult` (statements, rowsAffected); on failure `detail.operation` is the index of the failing operation | 7 |
| `schema_edit_preview` | `{ sessionId, edit, confirmed? }` | `SchemaEditPreview` (statements, warnings, destructive, transactional), nothing run | 9 |
| `schema_edit_apply` | `{ sessionId, edit, confirmed? }` | `SchemaEditResult` (statements); `confirmation_required` for a destructive plan without `confirmed`; on failure `detail.statement` (index or `null`) and `detail.applied` | 9 |
| `saved_query_list` | none | `SavedQuery[]` (every connection's and the global ones) | 8 |
| `saved_query_save` | `{ query: { id?, connectionId?, name, sql } }` | `SavedQuery`; `connectionId` absent means every connection | 8 |
| `saved_query_delete` | `{ id }` | none; the query's versions go with it | 8 |
| `saved_query_versions` | `{ id }` | `SavedQueryVersion[]` (id, queryId, sql, savedAt), newest first; a version is kept each time a save changes the SQL, at most 50 | 11 |
| `snippet_list` | none | `Snippet[]` by prefix (every connection's and the global ones) | 11 |
| `snippet_save` | `{ snippet: { id?, connectionId?, name, prefix, body } }` | `Snippet`; `invalid_argument` for an empty name or body, a prefix that is not one word of at most 50 characters, or a body over 64 KiB; `not_found` for an unknown id or connection | 11 |
| `snippet_delete` | `{ id }` | none; `not_found` if absent | 11 |
| `filter_preset_list` | `{ connectionId, tableKey }` | `FilterPreset[]` by name | 11 |
| `filter_preset_save` | `{ preset: { connectionId, tableKey, name, state } }` | `FilterPreset`; a preset with the same name on the table is replaced. `state` must be a JSON object under 64 KiB (`invalid_argument`); `not_found` for an unknown connection | 11 |
| `filter_preset_delete` | `{ id }` | none; `not_found` if absent | 11 |
| `export_result` | `{ sessionId, columns, rows, format, path }` | `ExportDone` (rowsWritten, path); refuses rows cut short for display | 8 |
| `export_table` | `{ sessionId, viewId, table, filter?, key?, sort, format, path }` plus an `onProgress` channel of `ExportProgress` | `ExportDone`; streams on the view connection `viewId`, cancel with `query_cancel` | 8 |
| `import_preview` | `{ path, options: CsvOptions }` | `CsvPreview { headers, rows }`: the header (or `Column 1`, `Column 2`, ...) and the first 20 records; fields that read as `NULL` are `null`. `import` when the file cannot be opened, `invalid_argument` with `detail.line` for malformed CSV | after v1 |
| `import_csv` | `{ sessionId, importId, table, path, options, columns: { column, source }[] }` plus an `onProgress` channel of `ImportProgress { rowsInserted }` | `ImportDone { rowsInserted }`: every record inserted in one transaction on the connection `importId` (cancel with `query_cancel`, close with `tab_close`); unmapped columns take their default. Unquoted fields equal to `options.null` are `NULL`; integers, numbers, booleans and `\x` hex binary are checked against the column type. Errors roll everything back: `invalid_argument` with `detail.line` for a bad record or value, or the database's code with `detail.firstLine`/`lastLine` for a refused `INSERT`; `read_only` on read-only connections | after v1 |
| `export_text` | `{ sessionId, columns, rows, format }` | `string`: the rows as CSV, JSON or `INSERT`, for copying | 8 |
| `settings_get` | none | `Settings` (theme, editorFontFamily, editorFontSize, editorKeymap (`standard` or `vim`), defaultRowLimit, defaultPageSize, historyCap, previewPolicy, nullText, checkForUpdates, reconnectOnStart, connectionColorBar, uiScale (80 to 150, steps of 10)); defaults until saved | 8 |
| `settings_set` | `{ settings }` | `Settings`; out-of-range values are refused with `invalid_argument` | 8 |
| `logs_dir` | none | `string`: the folder the log files are written to | 8 |
| `update_check` | none | `UpdateInfo { version, currentVersion, notes } \| null` (`null`: up to date). Remembers the update for `update_install`; `update_failed` when the release server cannot be reached or answers badly (D-036) | after v1 |
| `update_install` | none, plus an `onProgress` channel of `UpdateProgress { downloaded, total }` | never returns on success: the update is verified, installed and the app restarts. `not_found` without a checked update; `update_failed` for a bad download, signature or install, after which the update stays remembered for a retry | after v1 |

```ts
type QueryResult = {
  outcome: { kind: "rows"; columns: ColumnMeta[]; rows: Value[][]; truncated: boolean }
         | { kind: "affected"; rows: string };
  elapsedMs: number;
  statementClass: "read" | "write" | "ddl" | "transaction" | "session" | "unknown";
};
```

`profile` in `connection_save`/`connection_test` is a `ConnectionDraft`: a profile whose `id` is absent for a new connection. Options are validated against the driver's declared `options`.

## Secrets over IPC

Secrets travel only **from** the frontend to the backend, in `connection_save` and `connection_test` (`secrets: { dbPassword?, sshPassword?, sshKeyPassphrase?, jumpPassword?, jumpKeyPassphrase? }`, each `string | null`). No command returns a secret. `ConnectionProfile` reports only which secrets are stored (`savedSecrets: ["db_password", ...]`). Leaving a secret out of `connection_save` keeps the stored one; `null` deletes it; a string replaces it. `connection_test` uses the given password, else the stored one when the profile has an `id`.

## Tauri permissions

The window gets the minimum capability set: the app's own commands, the dialog plugin (file pickers for SQLite files, keys and exports) and the clipboard plugin. No shell, no HTTP, no general filesystem access from the webview. File paths chosen in dialogs are passed to Rust, which does the reading and writing.

## Long-running calls

A command call is one request and one response. Progress for long operations (exports, multi-statement scripts) is reported through a Tauri `Channel` passed as an argument, when a phase needs it. v1 result sets are bounded by the row limit and returned in one response.

## Events

| Event | Payload | When |
|---|---|---|
| `session_health` | `{ sessionId, status: "ok" \| "unreachable" \| "tunnel_lost" }` | An open session's state changed. Every 60 s the backend pings each session's idle connections (5 s timeout, never a connection with a statement in flight) and drops those that do not answer, so the next use reconnects; the metadata connection is reopened if needed. `unreachable` means no connection could be made; the frontend shows a banner until `ok`. `tunnel_lost` means the backend closed the session, as for the error code. |

## Schema browser

`schema_*` commands run on the session's metadata connection, never on a tab's, so a long statement in an editor tab does not hold up the tree. Results are cached per session, keyed by namespace and table; the cache is cleared by `schema_refresh` and after any statement classified as `ddl` runs in the session (whether or not it succeeded, since MySQL DDL can apply part of its work). The frontend sees `statementClass: "ddl"` in the `QueryResult` (or the error) and reloads the nodes it has open. Errors are per call, so a namespace the user may not read fails on its own node with `permission`, and a table dropped elsewhere fails with `not_found`. A lost metadata connection is reopened on the next call; a lost SSH tunnel closes the session with `tunnel_lost`, as for queries.

## Table data

`table_page`, `table_count` and `cell_full_value` run on the view's own connection, named by `viewId` exactly like an editor tab's `tabId`: a long page can be cancelled with `query_cancel { sessionId, tabId: viewId }`, and closing the view calls `tab_close` with it. They never wait for the schema tree or an editor tab. `key` is a list of `{ column, value }` equalities bound as parameters; `filter` is the user's `WHERE` expression and must be a single expression. Page cells are truncated like query results; `cell_full_value` fetches one whole value by the row's key.

## Edits

`operations` is a list of `{ kind: "insert", values }`, `{ kind: "update", key, set }` and `{ kind: "delete", key }`, each a list of `{ column, value }`. `key` holds the row key's original values and must name exactly the row key's columns. The backend refuses read-only sessions (`read_only`), views, tables without a row key, generated and identity-always columns, and truncated values (`invalid_argument`), whatever the UI allowed. Apply runs deletes, updates, then inserts in one transaction on the view's connection; an `UPDATE` or `DELETE` that does not affect exactly one row fails with `row_count_mismatch`, and everything is rolled back.
