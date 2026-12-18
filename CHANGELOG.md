# Changelog

All notable changes to Dunlin. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/). The version lives in the workspace `Cargo.toml` only.

## [Unreleased]

## [0.9.1] - 2026-12-18

### Fixed

- Closing the connection you are on now shows the next open connection (or the previous one, if it was last) instead of the empty screen.

## [0.9.0] - 2026-12-17

### Added

- Hide columns from a Columns picker in the result toolbar, drag column headers to reorder them, and freeze columns so they stay in view while the rest scroll. "Reset layout" puts every column back.
- A table remembers its column layout (widths, order, hidden and frozen columns) the next time you open it.
- Right-click a cell for Copy, Freeze through this column, Hide column, Show this row as a list, and, in a table's data, Filter by its value.
- Find in the loaded rows with ⌘F while the grid has focus: plain text, match case or a regular expression.
- Vim mode now also applies to editing a value in the cell viewer, not only to the SQL editor.

### Changed

- "Filter by value" moved from the table toolbar into each cell's context menu.
- Copy all and exporting the rows shown leave out hidden columns. Exporting the whole table still writes every column.

## [0.8.1] - 2026-12-17

### Fixed

- On MySQL and MariaDB, ending a server session that has already gone says "Session N no longer exists", as on PostgreSQL.

### Security

- Updated `serde_json` (RUSTSEC-2026-0649, -0650, -0659), `curve25519-dalek` (RUSTSEC-2026-0620) and `p521` (RUSTSEC-2026-0662) to their patched releases.

## [0.8.0] - 2026-12-16

### Added

- Filter a table by the selected cell's value: equals, differs, greater or less, contains, starts or ends with, or is (not) NULL. Each condition shows as a chip you can remove, and values with `%`, `_` or quotes match exactly.
- Filter presets: save a table's filter and conditions under a name and apply them again later.
- Copy rows as SQL `UPDATE` statements (for tables with a key), and export or copy rows as a Markdown table.
- The status bar sums, averages and counts the selected cells, with whole numbers kept exact. Table data can jump to a page number.
- Vim mode for the SQL editor, off by default, in Settings.
- Run a statement from the marker beside its first line, or run it and move to the next one.
- The status bar shows the cursor's line and column and the size of the selection.
- Snippets: save SQL under a prefix, then type the prefix to insert it, with tab stops to fill in.
- Saved queries keep their earlier versions; compare one with the current text and restore it.
- History can hide quick statements, show only errors, and export to a `.sql` file.
- Paste a connection URL to fill in a new connection, and copy a connection as a URL (never with its password).
- A query timeout per connection: a statement that runs longer is cancelled on the server and reported as timed out.
- Server sessions for PostgreSQL and MySQL: see who is connected and what they are running, and cancel a query or end a session. Dunlin's own sessions are protected, and read-only connections cannot end anything.
- Preview the rows an `UPDATE` or `DELETE` would change before you run it, from the editor or the confirmation dialog.
- Unlock writes on a read-only connection for the current session only, and lock it again from the status bar. Reopening the connection makes it read-only again.
- An optional bar along the top of the window in the active connection's colour.
- Pin editor tabs to keep them at the front and out of "Close others", and pin tables to the top of the schema tree.
- Interface zoom from 80% to 150% in Settings, or with ⌘=, ⌘- and ⌘0.
- With several connections open, a bar shows them all. ⌘1–⌘9 jump to one, and ⌃⌘← and ⌃⌘→ step through them.
- Find any open tab across connections with ⌘E, the tab count button or the command palette, then switch to it or close it.

### Fixed

- The Save button of the Settings dialog is reachable again in a small window: the settings scroll.

## [0.7.0] - 2026-12-03

### Added

- Format and Minify buttons when editing a JSON value in the cell viewer. Text that is not valid JSON is reported and left as it is.
- Redis and Valkey values can be formatted as JSON too, with the same buttons.
- Refresh a connection or a single database from the schema tree's context menu.
- A middle click on a tab closes it.

### Changed

- Redis and Valkey keys are browsed in a Keys tab in the main area instead of the sidebar: the key list on the left, the selected key's value beside it. Key names and the value editor are larger, and every value is edited in a multi-line box.

## [0.6.0] - 2026-12-01

### Added

- Compare two query plans: pin a plan from Explain or Explain analyze, then explain another statement on the same connection. The Plan tab shows both, with the change in time, cost, rows, full scans and hints, how each table is read, and which hints went away or appeared. When it is the same query after a change such as a new index, each step shows what changed.

## [0.5.1] - 2026-12-01

### Fixed

- Queries on a MySQL connection saved without a database no longer fail with "No database selected": each query tab has a Database picker. The choice applies to that tab only, is kept across reconnects and restarts, and follows a `USE` typed in the tab.

## [0.5.0] - 2026-11-26

### Added

- Format the SQL in a query tab with the Format button or ⇧⌘F: the selection, or the whole script when nothing is selected. Only whitespace changes; scripts with `DELIMITER` and SQL that does not parse are left alone.

## [0.4.0] - 2026-11-26

### Added

- Expand the cell viewer to most of the result area; it stays expanded while you move between cells.

### Changed

- JSON values open pretty-printed for editing and are stored minified. Numbers keep every digit, and strings and key order stay as written.

### Security

- Updated `cookie` and `url` to patched versions (RUSTSEC-2026-0594, RUSTSEC-2026-0592).

## [0.3.0] - 2026-11-25

### Added

- Edit a table's structure from its detail tab: add, rename, retype and drop columns, change nullability, defaults and comments, add and drop indexes, primary keys, unique keys, foreign keys and checks, and rename the table. Changes are staged and previewed as SQL before anything runs.
  - PostgreSQL and SQLite apply them in one transaction; MySQL and MariaDB stop at the first failure and list the statements that stayed applied.
  - SQLite changes that need a table rebuild keep every row, index, trigger, `AUTOINCREMENT` counter and table option, and never delete rows from child tables.
- Explain analyze: run a statement and see actual rows, loops and time for each step of its plan. Changes are rolled back afterwards (PostgreSQL, SQLite); MySQL and MariaDB measure queries only.
- Hints on query plans: the slowest step, row estimates off by 10x or more, large full scans, sorts and hashes that spilled to disk, and steps run many times. A full scan filtered on one column offers to stage an index on it.
- A Statistics tab in the table details: sizes, estimated rows, maintenance, and how often each index is used, with unused ones marked.
- Query statistics in the command palette: the heaviest statements from `pg_stat_statements` or `performance_schema`, or how to turn recording on.

## [0.2.2] - 2026-11-25

### Added

- The schema tree and key browser show each connection's colour and database logo; schema tree rows carry a thin edge in their connection's colour.

## [0.2.1] - 2026-11-20

### Added

- Each connection in the sidebar shows its database's logo before its name.

## [0.2.0] - 2026-11-20

### Changed

- The editor, data grid, command palette, shortcuts, update prompt, keychain, updater and logging come from Roost, the kit Dunlin shares with Whimbrel; the release workflow is Roost's shared `release-app.yml`. Behaviour is unchanged.

## [0.1.4] - 2026-11-18

### Added

- A script tab's connection can be changed from the editor toolbar; the tab moves to that connection with its SQL.
- Autocomplete in the table data `WHERE` filter.
- A setting to turn off reconnecting the connections that were open when the app quit.

### Fixed

- JSON and XML are highlighted when the cell viewer opens to edit them.
- No spelling correction in the table filter.

## [0.1.3] - 2026-11-17

### Added

- Right-click an open connection in the sidebar to refresh its schema or close it.

## [0.1.2] - 2026-11-16

### Added

- Redis and Valkey: the key browser groups keys into folders on the `:` separator.

### Changed

- Grid headers show only the column name, so it is not cut off; the type is shown on hover.

## [0.1.1] - 2026-11-16

### Added

- Connections to SQLite, PostgreSQL and MySQL/MariaDB, with TLS modes, passwords in the system keychain, and SSH tunnels with host key verification and an optional jump host.
- Connection folders, manual ordering and duplication.
- SQL editor: highlighting, schema-aware autocomplete, run statement under cursor or whole script, cancel, per-tab connections, results per statement, query history and saved queries.
- Schema browser with tables, views, columns, indexes, constraints and DDL.
- Table data view: paging, sorting, filtering, exact or estimated counts, JSON view, cell viewer for JSON and XML, foreign key navigation.
- Data editing: inline edits, inserts and deletes staged as a change set, previewed as SQL and applied in one transaction; read-only connections and confirmation for unfiltered changes.
- Export of results or whole tables to CSV, JSON or `INSERT` statements, streamed with progress and cancel; copy as TSV, CSV, JSON or `INSERT`.
- Settings (theme, editor font, defaults, history cap, NULL text), command palette, keyboard shortcut registry.
- Window, sidebar, open connections and tabs restored on start.
- Toasts, loading skeletons and per-panel error boundaries.
- Idle sessions are pinged; dead connections reconnect on next use, and an unreachable server is reported until it is back.
- Rotated log files and an "open logs folder" action; the cold start time is shown in Settings.
- App icon.

- Editing the rows of a plain single-table query; manual transaction mode with Commit and Rollback; visual `EXPLAIN` for every driver.
- SSH settings filled from `~/.ssh/config`; MySQL `DELIMITER` scripts; SQLite tables without a key edited by `rowid`; connection export and import without secrets.
- Redis and Valkey: a command console, a key browser, and editing values, TTLs and keys with a preview of the commands.
- Keyset pagination: next and previous pages of large tables seek instead of using `OFFSET`.
- CSV import into a table, with a column mapping, in one transaction.
- Linux packages (deb, rpm, AppImage for x86_64 and arm64); passwords in the Secret Service (GNOME Keyring, KWallet).
- In-app updates: a check at startup (can be turned off in Settings) and "Check for updates" in the command palette and Settings; updates are signature-checked, installed and the app restarts.
- The macOS app is code signed: with a Developer ID when available, otherwise with a self-signed certificate (or ad hoc), so the first launch shows "Open Anyway" instead of "damaged", and saved passwords stay accessible after an update.

### Security

- Every IPC argument type and the SQL and DDL parsers are fuzzed; CSV options, page offsets and SSH host keys are validated.
- `cargo audit` and `pnpm audit` clean, with accepted advisories recorded in `.cargo/audit.toml`.
