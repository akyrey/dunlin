# Phase 11: Workbench

## Goal

Make everyday browsing, querying and connecting faster and safer: a grid that can be searched, summarised, filtered from a cell and laid out to taste; editor conveniences including an optional Vim mode; moving between open connections and their tabs without going back to the sidebar; and connection features that guard against runaway queries and the wrong server. Several ideas come from Tabularis (Apache-2.0); this phase takes the ideas, not the code.

## Read first

DECISIONS D-003, D-006, D-008, D-017, D-021, D-022, D-025, D-033, D-039, D-040. [DRIVER_API.md](../DRIVER_API.md#capabilities), [IPC.md](../IPC.md), [SECURITY.md](../SECURITY.md). The Roost repository's `packages/grid` and `packages/editor` (the grid and editor live there, not here).

## Where the work lands

| Area | Repository | Reaches Whimbrel |
|---|---|---|
| Grid: summary, find, column visibility, freeze, reorder, transposed view, controlled layout | Roost `@roost/grid` | yes, by tag |
| Vim mode | Roost `@roost/editor` | yes, by tag |
| Searchable list of open tabs | Roost `@roost/ui` (from Whimbrel's `OpenTabsList`) | yes, replaces Whimbrel's own |
| Everything else | Dunlin | no |

Roost work follows D-040: change Roost with `scripts/link-roost.sh ../roost`, tag a release, then point Dunlin at the tag and run `scripts/unlink-roost.sh` before committing. Dunlin moved from Roost v0.1.3 to v0.1.6 in 11.1.

## In scope

**A. Grid** (both the table data tab and query results unless noted)

1. Selection summary: count, and for numeric cells sum, average, minimum and maximum, in the status bar.
2. Find in the loaded rows, plain or regex.
3. Hide and show columns, with a column picker that filters as you type.
4. Filter by this value from a cell's context menu (table data tab).
5. Transposed view: one row shown as a two-column list of names and values.
6. Freeze columns up to the selected one; reorder columns by dragging a header or from its menu.
7. Remember each table's layout; saved filter presets per table.
8. Copy rows as `UPDATE` statements; copy and export as Markdown.
9. Go to a page number (table data tab).

**B. Editor**

10. A run button in the gutter beside each statement; run the current statement and move to the next.
11. Cursor position and selection size in the status bar.
12. Vim mode, off by default, in Dunlin and Whimbrel.
13. Snippets with tab-stop placeholders.
14. Version history for saved queries.
15. History: filter by minimum duration, optionally search error messages, export the filtered list as `.sql`.

**C. Connections and safety**

16. Paste a connection URL into the form; copy a connection as a URL without its password.
17. Query timeout per connection.
18. Server sessions view: list them and cancel or terminate one.
19. Preview the rows an `UPDATE` or `DELETE` would change.
20. Unlock writes on a read-only connection for the current session only.
21. Optional colour bar along the window in the active connection's colour.
22. Pin editor tabs; pin tables and views to the top of the schema tree.
23. Interface zoom.

**D. Switching**

24. A bar of open connections above the tab strip, so switching connections no longer means finding them again in the sidebar.
25. A searchable list of every open tab in every open connection, from a button with the tab count (as in Whimbrel) and from a shortcut.

## Out of scope

Find and replace in the grid (a later addition, as staged edits). Conditional formatting. Excel export. Sessions for Redis (`CLIENT LIST`). Snippet sync or import/export. Everything in Tier 3 of the Tabularis review: ER diagram, copying tables between connections, the MCP server, notebooks, opening data files. A shortcut overlay already exists (⇧⌘/, task 8.10), and the classifier already treats `DELETE`/`UPDATE` inside a CTE, `PRAGMA` setters, `SELECT … INTO` and `EXPLAIN ANALYZE` of a write as writes or dangers, so neither is in this phase.

## A. Grid

### Roost grid changes

`DataGrid` today keeps widths and order internally and has no context menu. It gains, all optional, so Whimbrel keeps working without changes:

- `layout` / `onLayoutChange`: `{ widths, order, hidden, frozen }`, controlled. Without it the grid keeps that state itself, as now.
- `cellMenu(cell) => MenuItem[]`: items the app adds to a cell's context menu. The grid adds its own (copy, freeze through this column, hide column).
- `CellAdapter.numeric(value) => string | null`: the value as a decimal string when it is a number, for the summary. Adapters that leave it out get count-only summaries.
- `transposed` / `onTransposedChange`.
- `find` (query, regex flag, case flag) with `onFindResult({ matches, current })`. Matching uses `copyText`, so it finds what a copy would give, not the truncated preview.

### Selection summary

Computed in the grid by a pure function over the selected range and reported through `onSelectionSummary`, so each app places it. Dunlin shows it in `StatusBar` while the grid has focus.

- Count is always shown, nulls excluded and counted apart (`12 values, 3 null`).
- Sum, average, minimum and maximum appear when every non-null selected cell is numeric. Integers are summed as `BigInt`, so 64-bit values (strings on the wire, D-003) stay exact. A decimal or float makes the sum a `Number`, and the status bar marks it `≈`.
- Above `MAX_SUMMARY_CELLS` (100 000, a named constant) only the count is shown, so selecting a whole large result never freezes the UI.

### Find

⌘F while the grid has focus opens a find bar over the grid. The editor's own ⌘F is unchanged, because the shortcut follows focus. Enter and ⇧Enter move between matches, and the grid scrolls to each one. The bar shows "3 of 41". It searches the loaded rows only and says so ("in this page"). An invalid regex shows its error and matches nothing.

### Columns: hide, freeze, reorder

- The column picker sits in the grid toolbar. It lists every column with a checkbox, a search field and "Show all". Hidden columns are left out of copy and of "Export current results". Table exports still write every column, and the export dialog says so.
- Freezing uses sticky positioning. Frozen columns are always rendered, outside the column virtualiser's window. **Verify** that TanStack Virtual's column virtualisation leaves room for that, in the 11.2 spike.
- Reordering is display only. It never changes the `SELECT` or the export column order.

### Filter by this value (table data tab)

`TablePageRequest` gains `conditions: Vec<ColumnCondition>` next to `key`. Each condition is `{ column, op, value }` with `op` one of `eq`, `not_eq`, `contains`, `starts_with`, `ends_with`, `is_null`, `is_not_null`. `dbc-core` builds the SQL: the column through `Dialect::quote_identifier`, the value as a bound parameter, never concatenated. The `LIKE` forms escape `%`, `_` and the escape character in the value, and add an explicit `ESCAPE` clause.

Conditions show as removable chips beside the raw `WHERE` filter, combined with `AND`. A new condition starts again from the first page, as a new filter does (D-033). Binary and JSON cells offer only `is_null` and `is_not_null`.

### Layout memory and filter presets

- A table's layout (widths, order, hidden, frozen, transposed, sort) is saved per connection and table in `localStorage`, under `dunlin.layout.<connection id>.<schema>.<table>`. It's a UI convenience, like editor tabs (D-021). Columns that no longer exist are dropped when the layout is read back. "Reset layout" is in the column picker.
- Filter presets are named sets of a raw filter, conditions and sort. They're stored per connection and table in the store (migration, new table `filter_presets`), because they're user content worth keeping with saved queries. A preset menu sits beside the filter bar: apply, save current, rename, delete.

### Copy as UPDATE and Markdown

- `UPDATE`: one statement per selected row, setting the selected columns and keyed by the row key. It uses the same identity rules as edits (D-023, D-031: the primary key, a unique key, or SQLite `rowid`). Literals come from `Dialect::render_literal`, as for `INSERT`. It's offered only where the result knows its table and key: table data, and editable query results (D-027).
- Markdown: a pipe table with a header row. `|` is escaped, and newlines become `<br>`. It's added to `ExportKind`, so the export dialog and Copy as both offer it.

### Go to page

A page-number field in the pagination bar. A jump asks for that page by `OFFSET`, with no cursor. Next from there uses the cursor of the page it landed on, so seeking resumes (D-033). Previous from a page reached by a jump uses `OFFSET` until it reaches a page it has a cursor for. The field is disabled while the count is unknown.

## B. Editor

### Gutter run button and run-and-advance

The gutter shows a run marker on the first line of each statement. It uses the ranges `sql_split` already returns (D-008, D-021). Clicking a marker runs that statement through the normal run path: dangers, read-only and transactions all apply. A new shortcut runs the statement under the cursor and then moves the cursor to the start of the next statement. Pick a binding that isn't in `registry.ts` yet; ⌥⌘Enter is free today. Markers are recomputed on the same debounce as the split.

### Cursor position

`Ln 12, Col 5` in the status bar while the editor has focus, plus `(34 chars, 3 lines)` when there's a selection. The editor component reports it through an optional `onCursorChange` added in `@roost/editor`.

### Vim mode

- `@roost/editor` gains an optional `keymap: "standard" | "vim"` prop. With `"vim"` it loads the Vim extension lazily, so the default bundle doesn't grow. Library: `@replit/codemirror-vim`. **Verify** its current API, its CodeMirror 6 peer versions against Roost's, and how it must be ordered against other keymaps (it must come first).
- A status line inside the editor shows the mode (`NORMAL`, `INSERT`, `VISUAL`) and pending `:` commands.
- Dunlin setting `editorKeymap` (`"standard"` | `"vim"`) in `Settings` (D-025), validated in `dbc-store`, with a select in Settings → Editor.
- Escape: in Vim mode Escape belongs to the editor (back to normal mode), so it no longer cancels a run while the editor has focus. Cancel stays on the toolbar button. A second binding for cancel (⌘.) is added to the registry for everyone. App shortcuts that use ⌘ (run, format, save) keep working in every Vim mode, because Vim binds no ⌘ keys. **Verify** that in 11.2.
- `:w` saves the tab as a saved query, the same as ⌘S. No other Ex commands are mapped.
- Whimbrel adopts it by bumping its Roost tag and adding its own setting. That's done in the Whimbrel repository, tracked here as 11.12 so the phase isn't closed without it.

### Snippets

A snippet is a name, a trigger prefix, a body and a scope (one connection or all of them). It's stored in the store (new table `snippets`). The body uses CodeMirror's snippet syntax, `${1:placeholder}` and `${}`. Completion offers snippets whose prefix matches, above schema completions, and accepting one moves through its tab stops. **Verify** `snippetCompletion` in `@codemirror/autocomplete`. Snippets are managed in a Snippets section of the sidebar next to Saved queries: new, edit, duplicate, delete, search.

### Saved query versions

Saving over an existing saved query first copies the old text into `saved_query_versions` (`query_id`, `sql`, `saved_at`). It keeps the last `MAX_SAVED_QUERY_VERSIONS` (50) per query and deletes the oldest after that. Versions are listed per saved query, newest first. Each version can be opened read-only beside the current text, and "Restore" puts it back into the tab as an unsaved change. Deleting a query deletes its versions.

### History

- The `HistoryQuery` store filter gains `min_duration_ms` and `search_errors`. With `search_errors` the text search also matches `error`. Both are controls in the history panel.
- "Export…" writes the entries currently filtered, oldest first, to a `.sql` file. Each statement is preceded by a `-- 2026-12-15 10:42:03 · 120 ms · ok` comment and ends with `;`. Statements are written as recorded. History never holds cell values (SECURITY.md).

## C. Connections and safety

### Connection URLs

`features/connections/connectionUrl.ts`, pure and unit-tested:

- Parse fills the form from `postgres://`, `postgresql://`, `mysql://`, `mariadb://`, `redis://`, `rediss://` and `sqlite:` / `file:` paths. That covers user, host (IPv6 brackets dropped), port, database, and TLS mode from `sslmode`/`ssl-mode`. A `%` that isn't a valid escape is kept literally instead of failing. A password in the URL goes into the form's password field, and only reaches the keychain if the user saves with "remember". It's never written to the profile.
- An unknown scheme or a parse failure shows the reason under the field and changes nothing.
- "Copy as URL" on a connection's context menu builds the URL from the profile with no password and no SSH settings. It percent-encodes user and database.

### Query timeout

`ConnectionProfile.query_timeout_secs: Option<u32>`: none by default, 1 to 86 400 when set. The session manager enforces it, not the driver. An editor run or a table page that's still running when the timer expires is cancelled through the driver's existing cancel (D-017), and the result is the error `QueryTimedOut { after_secs }`. One mechanism works for all four drivers, with no server-specific settings. Exports, imports and Explain analyze are exempt, because they're long by design and have their own cancel. The timeout is shown in the connection form under Advanced.

### Server sessions

`Connection::server_sessions() -> Option<Vec<ServerSession>>` and `Connection::end_session(id, EndSession::Cancel | EndSession::Terminate)`, gated by capability `server_sessions`:

| | PostgreSQL | MySQL / MariaDB | SQLite, Redis |
|---|---|---|---|
| List | `pg_stat_activity`: pid, user, database, client address, state, started, running query | `information_schema.PROCESSLIST` | none |
| Cancel | `pg_cancel_backend(pid)` | `KILL QUERY id` | — |
| Terminate | `pg_terminate_backend(pid)` | `KILL id` | — |

The id is a bound parameter where the server allows it. MySQL `KILL` takes no parameter, so the id is parsed as an unsigned integer and rendered as one, never taken as text. The Sessions dialog opens from the command palette, like Query statistics. It marks the app's own sessions and refuses to end them. It asks for confirmation before ending any other session. It's refused on read-only connections, because ending another session changes the server. The query column is the server's text; it's not logged.

### Preview affected rows

For an `UPDATE` or `DELETE` under the cursor, the editor offers "Preview affected rows". It's also shown in the danger confirmation dialog. `dbc_core::sql::affected_preview(statement, rules) -> Option<String>` uses the shared lexer to rewrite only the simple forms:

- `UPDATE <table> SET … [WHERE …]` → `SELECT * FROM <table> [WHERE …]`
- `DELETE FROM <table> [WHERE …]` → `SELECT * FROM <table> [WHERE …]`

The `WHERE` text is the user's own statement, copied verbatim; no values are added. The result runs as a normal read with the tab's row limit, plus a `SELECT COUNT(*)` with the same `WHERE`. The following get `None`, and the action is disabled with the reason as a tooltip: joins, `USING`, `FROM` in an `UPDATE`, a CTE, `ORDER BY`/`LIMIT` on the write, `RETURNING`, more than one table, and placeholders.

### Unlock writes for this session

For a connection whose profile is read-only, "Unlock writes" (on the status bar badge and in the palette) asks for confirmation that names the connection. It then reconnects that session without the read-only guard. The badge turns into a red `WRITES UNLOCKED` with a "Lock" button, and the colour bar (if on) pulses once. The unlock is never saved. Closing the session, restarting or pressing "Lock" restores read-only; locking means reconnecting again. An open manual transaction (D-028) must be committed or rolled back before either reconnect. A SQLite file opened read-only (FR-1.3) is reopened read-write the same way.

### Colour bar

Setting `connectionColorBar: bool`, off by default. When it's on, a 3 px bar runs along the top of the window in the active tab's connection colour, and nothing shows for a connection without one. It adds to the colour dot in the status bar; it doesn't replace it.

### Pins

- Editor tabs: "Pin tab" in the tab's context menu. Pinned tabs sit leftmost, show a pin instead of the close button, are skipped by "Close others" and ⌘W, and are saved with the tab (D-021 gains `pinned`).
- Tables and views: "Pin" in the schema tree's context menu. They're listed in a Pinned group at the top of their database, saved in `localStorage` under `dunlin.pins.<connection id>`. A pin whose object no longer exists is dropped silently when the tree loads, which is a UI convenience, not an error.

### Interface zoom

Setting `uiScale` (80 to 150 percent, steps of 10, default 100). ⌘= and ⌘− step it and ⌘0 resets it, registered in the shortcut registry. It's applied with the webview's zoom. **Verify** `WebviewWindow::set_zoom` in Tauri 2 and how it interacts with `devicePixelRatio`-based canvas sizing. Grid row height and column widths scale with it, because they're in CSS pixels.

## D. Switching

Today the workspace shows only the active connection's tabs. The only way to reach another open connection is to click it again in the sidebar's connection list (`sessionsStore.open` focuses an existing session).

### Open connections bar

- Shown above the tab strip when two or more sessions are open. One chip per open session, in the order they were opened, with the connection's colour, logo (D-041), name and read-only badge. Clicking a chip calls `sessionsStore.activate`, and that connection's tabs come back as they were left, because each session keeps its own workspace.
- A chip's context menu has Refresh schema, Close connection (with the unsaved-work guard), and Copy as URL (11.18).
- ⌘1–⌘9 focus the first nine open connections, and ⌃⌘→ / ⌃⌘← step through them. The tab shortcuts (⌃Tab, ⌘⌥←/→) still move within the active connection. None of these keys are in `registry.ts` today.
- A session that was lost (`markLost`) disappears from the bar, as it does from the sidebar.

### Open tabs list

- The generic list moves to `@roost/ui` as `OpenTabsList`, from Whimbrel's `features/tabs/OpenTabsList.tsx`. It keeps the behaviour (search field focused on open, arrow keys, Enter, Escape, close button per row, dismiss on outside click). The app supplies the rows: `{ id, title, detail, marker?, dirty, group? }`, and `group` adds headed sections. Whimbrel then uses the Roost component instead of its own (11.29).
- Dunlin lists every view of every open session, grouped by connection (colour dot and name), active connection first. A row shows the tab's title, its kind (query, table, data, key), and for table and data views the schema-qualified name. Editor tabs with unsaved text are marked dirty. Search matches the title, the qualified name and the connection name.
- Picking a row activates its session and then the view. Closing a row closes that view through the same path as the tab strip, so unsaved edits still ask first.
- It opens from a button at the right of the tab strip showing the total count ("12"), from ⌘E, and from the palette command "Find an open tab".

## Tasks

### Setup

- [x] 11.1 Bump Dunlin to the current Roost tag (v0.1.6); fix anything the three releases changed. Existing tests pass.
- [x] 11.2 Spike: frozen columns with column virtualisation in `@roost/grid`, and `@replit/codemirror-vim` with Roost's CodeMirror versions and app ⌘ shortcuts. Record results in this brief; fix the brief where it's wrong.

### A. Grid (Roost)

- [x] 11.3 Controlled `layout` with widths, order, hidden and frozen; column picker; drag and menu reorder; freeze through column. Grid tests for each, including copy skipping hidden columns.
- [x] 11.4 Selection summary: pure function with tests for integers past 2^53, decimals (`≈`), nulls, mixed text, and the cell cap; `onSelectionSummary`.
- [x] 11.5 Find bar: plain, case and regex matching on `copyText`, next and previous, scroll to match, invalid regex. Tests.
- [x] 11.6 Transposed view, with keyboard navigation and copy. Tests.
- [x] 11.7 `cellMenu` context menu hook. Tag a Roost release with 11.3–11.7.

### A. Grid (Dunlin)

- [x] 11.8 `ColumnCondition` in `TablePageRequest`; SQL built in `dbc-core` with bound values and escaped `LIKE`. Unit tests per op and dialect; conformance case that `%` and `_` in a value match literally. Chips and the "Filter by this value" menu in `TableData`.
- [x] 11.9 Layout memory per table in `localStorage` with stale-column cleanup; filter presets (store migration, commands, menu). Tests.
- [x] 11.10 Copy as `UPDATE` (rows with a key only) and Markdown export/copy. Unit tests with awkward values, as in 8.1.
- [x] 11.11 Status bar summary and go to page (with the D-033 cursor rules above). Tests.

### B. Editor

- [ ] 11.12 Vim mode in `@roost/editor` (lazy, mode line), Roost release; Dunlin setting, ⌘. cancel binding, `:w`; **Whimbrel**: bump the Roost tag and add its own setting, in its repository.
- [x] 11.13 Gutter run markers and run-and-advance. Tests that a marker runs through the danger check.
- [x] 11.14 Cursor position and selection size in the status bar.
- [x] 11.15 Snippets: store table and commands, completion with tab stops, sidebar management. Tests.
- [x] 11.16 Saved query versions: store table, cap, list, side-by-side view, restore. Store tests for the cap and cascade delete.
- [x] 11.17 History: minimum duration, error search, `.sql` export. Store and frontend tests.

### C. Connections and safety

- [x] 11.18 Connection URL parse and copy, with tests for every scheme, IPv6, bad escapes, TLS params and the no-password rule.
- [x] 11.19 Query timeout: profile field and validation, session manager timer with cancel, `QueryTimedOut`, exemptions. Command tests with the fake driver; conformance case per SQL driver with a sleeping query.
- [x] 11.20 Server sessions: per-driver `server_sessions` and `end_session`, refusal of own sessions and on read-only, the dialog. Integration tests on PostgreSQL and MySQL.
- [x] 11.21 `affected_preview` in `dbc-core` with tests for every accepted and refused form; editor action and danger dialog button.
- [x] 11.22 Unlock and lock writes: reconnect in the session manager, transaction check, badge, never saved. Command tests that a restart is read-only again.
- [x] 11.23 Colour bar setting; pin tabs and pin tables. Tests.
- [x] 11.24 Interface zoom setting and shortcuts.

### D. Switching

- [x] 11.25 `OpenTabsList` in `@roost/ui` with groups, ported from Whimbrel with its tests; Roost release.
- [x] 11.26 Open connections bar with chips, context menu and the unsaved-work guard on close. Tests that switching keeps each session's active tab.
- [x] 11.27 ⌘1–⌘9 and ⌃⌘←/→ in the shortcut registry, with tests for order and wrapping.
- [x] 11.28 Open tabs list across sessions: rows, grouping, search, pick and close, ⌘E and the palette command. Tests.
- [ ] 11.29 **Whimbrel**: replace its `OpenTabsList` with the Roost one after bumping the tag, in its repository.

### End to end

- [x] 11.30 E2E: filter by a cell value, hide a column, reopen the table and find the layout kept; run a statement from the gutter; time out a slow query; unlock and relock a read-only connection; with two connections open, switch with the bar and with ⌘E, and find each connection's tabs as they were left.

## Notes from implementation

Choices made while implementing, without waiting for review. Each says why; change any of them by editing this list and the code together.

- 11.1: Roost v0.1.4–v0.1.6 changed only `Modal` (optional `size`, focus on open) and the release workflow, which now takes notes from the tag's CHANGELOG section. Dunlin's CHANGELOG already has one section per version, so releases need no change. The full test suite showed an unhandled jsdom error under load (CodeMirror measuring text in an animation frame after a test ended); the test setup now stubs `Range.getClientRects` and `Range.getBoundingClientRect`.

- Roost and Whimbrel blocked: this session may write only inside the Dunlin checkout (`permissions.blockWritesOutsideWorkingDirectories`), so nothing in `../roost` or `../postman-clone` can change. Tasks 11.3–11.7, the Roost and Whimbrel parts of 11.12, 11.25 and 11.29 wait for a session with those folders added (`/add-dir ../roost ../postman-clone`). In the meantime:
  - The selection summary (part of 11.4) is a pure function in Dunlin (`features/grid/summary.ts`) fed by the grid's existing `onSelectionChange` range, shown in the status bar. It moves to `@roost/grid` with 11.4.
  - "Filter by this value" (11.8) works on the focused cell from a Filter menu in the table data toolbar, since the grid has no cell context menu until 11.7.
  - Vim mode (11.12) goes into Dunlin's own SQL editor (`SqlEditor.tsx`, which is not the Roost editor). The Roost `CodeEditor` (cell viewer, JSON) and Whimbrel follow with the Roost work.
  - The open tabs list (11.28) is built in Dunlin, adapted from Whimbrel's `OpenTabsList`, ready to move into `@roost/ui` with 11.25.
  - Layout memory (part of 11.9) waits for the controlled layout in 11.3; filter presets do not.
- Roost design for 11.3 (not yet written): the grid keeps selection in display positions and hands cells to the app in source column indexes; `onSelectionChange` becomes `{ top, bottom, columns }` with source indexes in display order. That breaks the callback's type, so it is Roost v0.2.0. Whimbrel does not use the callback. Frozen columns: an in-flow group with `position: sticky` inside each row (rows become flex), since the cells themselves are absolutely positioned and cannot be sticky; the column virtualiser then skips the frozen indexes. Pure layout functions (order, hide, freeze, prune) are drafted in this design and keyed by column name.
- 11.8: a pattern binds as `text` (`$n::text::text` on PostgreSQL), so a `varchar` or `citext` column compares with a text pattern. `LIKE` follows each server's case rules: case-sensitive on PostgreSQL, the collation's on MySQL, ASCII case-insensitive on SQLite; the brief does not promise more. A cut text value (longer than the page's display limit) offers only "starts with" and "contains", since equality and "ends with" would compare the cut text. Conditions also apply to "Export the whole table" and to counts. The conformance check ran on SQLite; Docker was not running, so PostgreSQL and MySQL run it in CI.
- 11.10: `UPDATE` copies send the selected columns plus the row key's columns (in table order), so the key need not be selected; the format is refused when a key column is missing or nothing besides the key is selected. It is offered on table data and on editable query results (D-027), where the key is known. Markdown writes `NULL` for null cells and is offered in Copy as and in the export dialog (`.md`).
- 11.11: the status bar shows the summary of the grid whose selection changed last (a small store keyed by the grid), and clears it when that grid goes away, rather than following keyboard focus. The page field counts pages from the estimate as well as from an exact count, so after an estimate the last page may come back short or empty. A jump sends `offset` with no cursor; Next from the page it reaches seeks again.
- 11.9 (filter presets): a preset belongs to a saved connection and a table (the same key as the recent-filter history) and keeps the raw filter, the value conditions and the sort, not a followed foreign key's match. The store keeps the state as an opaque JSON object (checked to be an object under 64 KiB); the frontend owns its shape and refuses a preset it cannot read whole. Saving under an existing name replaces it, and the dialog says so. The menu is one list: apply items, "Save current filter…", then delete items. Layout memory, the other half of 11.9, waits for 11.3, so the task stays open.
- 11.13: the marker sits in its own gutter beside the fold gutter, one per line even when several statements start on it (it runs the first). Each marker carries its statement's start, so a click needs no position lookup, and it runs through the same path as ⌘Enter with the cursor at that start: dangers, read-only and transactions apply. Markers come from the split ranges, so they vanish while the text changes and come back on the split's debounce. Run and advance is ⌥⌘Enter; with a selection it runs the selection and leaves the cursor; after the last statement the cursor stays. `statementAt` now prefers a statement starting at the cursor over one ending there, so `a;b` with the cursor at `b` runs `b`. CodeMirror marks the gutters `aria-hidden`, so the markers are for the pointer; the shortcuts are the keyboard path. The marker's colours live in a base theme in Dunlin, since the editor theme is in Roost.
- 11.14: Dunlin's `SqlEditor` reports the cursor to a small store keyed by the editor (as the 11.11 summary is keyed by the grid) rather than through an `onCursorChange` prop in `@roost/editor`, which can move there with the rest of the editor work. It shows while the editor has focus and clears on blur or unmount. Columns and the selection's character count are code points, so an emoji counts once; lines are the lines the selection touches.
- 11.15: `snippetCompletion` in `@codemirror/autocomplete` 6.20 works as the brief assumed (`${1:name}` fields, Tab and Shift-Tab, `${0}` last). Snippets are a completion source added through `EditorState.languageData`, so they complete in SQL and in the Redis editor alike, with a boost of 50 above schema names. The source must be created once per editor: the autocompleter tells sources apart by identity, and a new function per call drops its results. The prefix is one word (no whitespace) of at most 50 characters; snippets are not unique by prefix, and two with the same prefix are both offered. Duplicate saves a copy named "… copy" with the prefix plus `2`. Clicking a snippet in the sidebar edits it; the dialog offers "this connection only" or "every connection", as Save query does. The pure module is `features/snippets/model.ts`, because `snippets.ts` and `Snippets.tsx` clash on a case-insensitive file system.
- 11.16: a version is kept only when a save changes the SQL (a rename alone keeps none), in the same transaction as the update. Its `saved_at` is the old row's `updated_at`, so a version is dated by when that text was saved, not when it was replaced. The list is a "Versions" action on each saved query in the sidebar; the dialog picks the newest version and shows it beside the current saved text, both read-only. "Restore" opens or focuses the query's tab and replaces its text (a new revision, so the editor reloads it and the editor's undo history starts again); nothing is saved until ⌘S, which then keeps the replaced text as a version in turn.
- 11.17: the list and the export share one filter in the store (`HistoryFilter`), so the file holds exactly what the panel shows, all pages of it. Times in the file are local: the frontend sends its current UTC offset and the store turns epoch milliseconds into a civil date itself (no date crate), so an entry from the other side of a daylight-saving change is off by that hour. The outcome is `ok` or `error`; the error text is not written, only the statement. A statement whose last line has a `--` comment gets its `;` on the next line, where the comment cannot swallow it. The minimum duration is a number field ("At least … ms", blank for none) and "Search errors" a checkbox, on a second row of the history panel beside Export….
- 11.18: the parser is written by hand: `URL` treats these schemes as opaque, so it neither splits IPv6 hosts nor tolerates a stray `%`. User info splits at the last `@` and the first `:`, so an unescaped `@` in a password still reads. "Fill from URL" is a field at the top of the connection form; the form has no separate "remember" choice, so a password from the URL goes into the password field, which is saved to the keychain on Save like a typed one and never into the profile, and the URL field is emptied once used. A new connection switches to the URL's type, keeping its name, colour and folder; a saved one refuses another type's URL. `allow` reads as `prefer`; `rediss://` means `verify-full`. "Copy as URL" writes `sslmode` (PostgreSQL) or `ssl-mode` (MySQL) always, so the copy round-trips, and `rediss` for Redis with TLS. Every connection in the sidebar now has a context menu, because copying needs no session; Refresh schema and Close connection are only offered while it is open.
- Vim library: `@replit/codemirror-vim` 6.4.0; peer dependencies `@codemirror/{view,state,search,commands,language}` 6.x, which match Dunlin's.
- 11.2, Vim half (spike result): `@replit/codemirror-vim` 6.4.0 works with Dunlin's CodeMirror 6 packages. The app's editor bindings (⌘Enter, ⌘⇧Enter, ⌘⇧E, ⌘⇧F, ⌘S) are a `Prec.highest` keymap and still fire in normal and insert mode; Vim takes Escape. The frozen-columns half needs Roost, so 11.2 stays open.
- 11.12 (Dunlin part): the setting is `editorKeymap` (`standard` | `vim`, default `standard`) in `Settings`, chosen under Settings → Editor keys and applied live to open editors. Vim loads with a dynamic `import()` (its own ~120 KB chunk) into a compartment placed before `basicSetup`, as the library asks. Its own status panel (`vim({ status: true })`) is the mode line: `--NORMAL--`, `--INSERT--`, `--VISUAL--`, and the `:` prompt. Cancel gained ⌘. as a second key, bound at the highest precedence so Vim never takes it; Escape still cancels in the standard keymap. `:w` goes through the library's `CodeMirror.commands.save` hook, routed per editor through a `WeakMap`, and saves as ⌘S does. This lives in Dunlin's `SqlEditor.tsx` until `@roost/editor` can take it (the Roost part of 11.12 is blocked), so the task stays open.
- 11.19: the timeout is `query_timeout_secs` on the profile (migration 12, a nullable column), validated 1 to 86 400 by the store and by the form. `Session::on_tab_timed` wraps `on_tab`: when the timer fires it calls the connection's cancel handle and then waits for the same statement to end, so the driver's own cancel path (D-017) is the only one. A statement that ends `cancelled` after the timer fired becomes `query_timed_out` ("The query was cancelled after N seconds, the connection's query timeout"); one that finishes anyway keeps its result, and any other error is kept. The error is a `DbErrorCode`, not a struct with `after_secs`: the seconds are in the message, which is what the editor shows. Timed: every editor statement (including the `BEGIN` the manual transaction mode sends), `table_page` and `table_count`. Not timed: exports, imports, Explain analyze, `cell_full_value`, applying edits and `use_namespace`. The timeout is read when the session opens, so a change applies to the next session. The form had no Advanced section; it now has a folded `<details>` "Advanced", open when a timeout is set. The conformance case is a command test instead of a `dbc-core` conformance case, because the timeout lives in the session, not the driver: SQLite runs in the normal suite, PostgreSQL (`pg_sleep`) is `#[ignore]` (Docker), and MySQL relies on the existing per-driver cancel conformance case, since the timeout only calls that cancel.
- 11.20: rather than one `server_sessions() -> Option<Vec<_>>`, the driver trait has `server_sessions()` and `end_session(id, how)` that default to `unsupported`, gated by a `serverSessions` capability (PostgreSQL and MySQL; not SQLite or Redis), as `query_stats` is. "Own" means the connections of this app session (metadata and every tab), found through `server_session_id()` on each connection; other Dunlin windows or another Dunlin are listed as foreign. `seconds` is the time in the current state (`now() - state_change` on PostgreSQL, `TIME` on MySQL), not the connection's age. Ids are numeric on both servers, so `numeric_id` refuses anything else before a statement is built: PostgreSQL binds the pid, MySQL renders a parsed `u64` into `KILL`, which takes no parameters. Ending a pid that is gone is an error ("Session 77 no longer exists") rather than a silent no-op. The conformance case accepts either a cancellation error or a row from the cancelled statement, since MySQL's killed `SLEEP` returns 1 instead of failing. The dialog reloads after each action and disables Cancel query on idle sessions.
- 11.21: `affected_preview` returns `Option<AffectedPreview>` rather than `Option<String>`: `None` for a statement that is not an `UPDATE` or `DELETE`, else the two `SELECT`s or a refusal with its reason, which the button shows as its tooltip. It rides on `sql_split` (each range gains `affected`), so the editor knows the state at the cursor without another call. Besides the refusals in the brief, `UPDATE ONLY`, `WHERE CURRENT OF` and anything else unrecognised are refused; MySQL's `LOW_PRIORITY`, `IGNORE` and `QUICK` are skipped; an alias (`UPDATE t AS x`) is kept so a qualified `WHERE` still works. A trailing comment after the `WHERE` is dropped. Placeholder detection is lexical (`?`, `$1`, `:name`, not `::`), so PostgreSQL's `?` JSON operator is refused too: a false refusal is harmless, a wrong preview is not. The preview runs as a normal two-statement run (rows, then the count) placed at the write's range, shown on the rows result; it never runs the write, and a preview from the danger dialog dismisses the confirmation. The dialog offers it only when the run is that one statement.
- 11.22: unlocking replaces the `Session` in the manager under the same id (`SessionManager::reopen`) rather than flipping a flag on it: the guard lives in the connection config and in each driver's connections (SQLite opens the file read-only), so every connection must be new. The new metadata connection is made first; if it fails, the old session is untouched. The tunnel, the tabs' databases (D-046) and their manual/auto-commit modes move over; tab connections reopen on next use. A running statement refuses the reopen as an open transaction does, since closing its connection would cut it short. Only a profile saved read-only can be unlocked. Locking needs no confirmation (it only makes things safer); unlocking asks, naming the connection. The badge itself is the unlock button. The colour bar pulse waits for the colour bar (11.23).
- 11.23: the colour bar is `connectionColorBar` in `Settings` (off by default), drawn above the whole window by `ConnectionColorBar`; it pulses once (`color-bar-pulse`, none under reduced motion) when the active session is unlocked, finishing that part of 11.22. Pinning is on editor tabs only (data, table and key tabs have no pin), from a tab context menu that also holds "Close others" — the strip had no context menu before. "Close others" leaves pinned tabs and any tab that would ask first (unapplied edits, a running statement, an open transaction) open and says how many stayed, rather than stacking confirmations. A pinned tab has no close button and ignores ⌘W and middle-click; dragging keeps pinned and unpinned tabs in their own groups. The saved tab (D-021) gains `pinned`, written only when true. A pinned table is shown in a Pinned group at the top of its database and still in its usual group, so the tree's structure does not depend on pins; pins are table keys, the same as the data views' keys.
- 11.24 (Verify result): `@tauri-apps/api` 2.12 has `getCurrentWebview().setZoom(factor)`, which needs the `core:webview:allow-set-webview-zoom` permission (now in the default capability); it is wrapped as `setInterfaceZoom` in `src/ipc/window.ts`. The grid draws DOM cells, not a canvas, so nothing depends on `devicePixelRatio` and row heights and widths scale with the zoom. The setting is `uiScale`, validated by the store (80 to 150, multiple of 10); the shortcuts save it, and one effect applies whatever is saved, so the settings view and the keys cannot disagree. `@roost/shortcuts` splits bindings on `-`, so it cannot express ⌘−: the three zoom shortcuts are listed in the registry for the shortcut list (⌘− written with a Unicode minus) but matched by Dunlin's own `zoomAction`. Teaching Roost a `Minus` key name belongs with the Roost work.
- 11.26, 11.27: the opening order is the key order of `sessionsStore.sessions` (string keys keep insertion order, and unlocking writes replaces a session in place), so no separate list is kept. The bar sits at the top of the main area, above the workspace's tab strip, and appears from two open sessions. A chip's Close uses the sidebar's `disconnect`, so unapplied table edits refuse it the same way. ⌘1–⌘9 is one registry entry with nine keys, and the handler reads the digit; the keys live in the app's handler, and the workspace's handler leaves them alone. On Windows and Linux `Ctrl-Mod-Arrow` resolves to Ctrl+Arrow, the word-jump keys; Dunlin is used on macOS today, so that is left for whoever ships a non-mac build.
- 11.28: the list is a generic `features/tabs/OpenTabsList.tsx` (rows with title, detail, kind marker, dirty flag and group), ready for `@roost/ui` with 11.25. Rows come from every open session, the active connection's group first. A tab is dirty when it is linked to a saved query whose SQL differs from the tab's text; there is no other per-tab dirty state to show. Picking a row activates its connection and then the tab. Closing a row activates its connection and hands the close to that workspace through `openTabsStore.closeRequest`, so the usual guards (unsaved edits, running query, open transaction) still ask first; pinned tabs can be closed from the list, as the list is an explicit per-tab action. ⌘E is the global `open-tabs` shortcut, and the palette has "Find an open tab". The count button sits at the right end of the tab strip.
- 11.30: `e2e/workbench.spec.ts` covers filter by value, the gutter run marker, the query timeout, unlocking and relocking writes, and switching between two connections with the bar, the open tabs list and ⌘E. The mock backend gained `session_writes_set` and the connection's timeout on a sleeping statement. Hiding a column and finding the layout kept after reopening wait for 11.3 and 11.9, so the task stays open. CodeMirror hides its gutters from assistive tech, so the spec finds the run marker by its label rather than its role. The run also caught two older faults, fixed here: the Settings dialog had grown past a 720 px window, leaving Save out of reach (the form now scrolls; Roost's `Modal` should cap its height, for 11.25's release), and `redis.spec.ts` still expected a tab per selected key from before keys moved into the Keys view.

- Roost v0.2.0 (tagged from a separate Roost session) carries 11.3–11.7, the Roost half of 11.12, 11.25, a height cap on `Modal` and `Mod--` for the minus key. Dunlin moved to it in one commit: `onSelectionChange` and `toTsv` take a `SelectionRange` (`{ top, bottom, columns }`, source columns in display order), so Copy as, copying as `UPDATE` and the editing actions read `columns` instead of `left..right`. `@codemirror/search` is now a direct dependency (a peer of `@roost/editor`). The Settings form no longer scrolls itself, and the zoom keys are ordinary registry shortcuts (`Mod-=`, `Mod-Shift-=`, `Mod--`, `Mod-0`) instead of being matched by hand.
- 11.2: done in Roost; its `SPIKE-11.2.md` holds the details. Frozen columns work with TanStack Virtual when the virtualiser is given only the unfrozen columns, with `scrollMargin` and `scrollPaddingStart` set to the row-number and frozen width (the brief said it would "skip" the frozen indexes). `@replit/codemirror-vim` 6.4.0 fits Roost's CodeMirror versions. It must come before `basicSetup`: its keys are a `keydown` handler, and every keymap runs from one handler where the first keymap sits, so `Prec` does not order them against Vim. App keymaps stay at `Prec.highest` for `basicSetup`'s sake. On macOS every ⌘ shortcut works in every Vim mode. Off macOS, Vim takes these keys before any keymap: ⌃D ⌃U ⌃V ⌃R ⌃O ⌃A ⌃X ⌃E ⌃F ⌃B in normal and visual mode, and ⌃W ⌃U ⌃D ⌃R ⌃C in insert mode. No Dunlin editor shortcut uses them today.
- 11.4: Dunlin's stand-in summary (`features/grid/summary.ts`) is gone. The grid computes the summary from `valueCells.numeric` (int, uint, float and decimal values give their string; everything else gives none) and reports it through `onSelectionSummary` to the status bar. Dunlin's summary tests now run Roost's `summarize` over Dunlin's adapter. One difference from the stand-in: a whole-number float such as `3` now counts as exact.
- 11.25: Dunlin uses `OpenTabsList` from `@roost/ui` v0.2.0 and its own copy is gone; the rows, labels and behaviour are the same, and the list's tests live in Roost. Whimbrel's switch is 11.29, in its repository.
- 11.3 (Dunlin side), 11.9: `ResultView` holds the grid's layout (`useGridLayout`), so the toolbar's Columns picker, "Reset layout", Copy as and Export read it. Hidden columns are left out of "Copy all" and of exporting the rows shown. A whole-table export still writes every column, and the export dialog says so when columns are hidden. A table's data tab passes `layoutKey`, so its layout is saved under `dunlin.layout.<connection id>.<schema>.<table>` (the catalog where there is no schema) and read back without columns that are gone. Query and key results keep their layout only while the same columns are shown; it starts over when a new result has other columns, so hiding `id` in one query does not hide it in the next. Unlike the brief, the saved layout holds no sort and no transposed flag. The sort is part of the table's query, which filter presets already keep, and the transposed view shows one row, so restoring it on the next visit would show a row that may not be there.
- 11.30: the E2E now also hides a column, closes the table, reopens it and finds the column still hidden.
- 11.20, found in CI: the server sessions conformance case dropped `end_session` calls part way. Its cancel loop raced the victim's statement in a `select!`, so when the statement ended, a `KILL QUERY` could be dropped between sending and reading the reply. `mysql_async` does not drain a reply left unread on a single connection, so the watcher's following queries each read the previous one's reply. That made an unknown id look accepted, and later made a live session look gone. The loop now awaits each `end_session` to its end and only races the wait between tries. The app never drops a driver call part way (the query timeout cancels and then waits), so this is the test's race, not the app's. MySQL ending a gone session now looks it up first and says "Session N no longer exists", as PostgreSQL does.
- 11.5, 11.6: the find bar (⌘F while the grid has focus) and the transposed view (the cell menu's "Show this row as a list") are built into the grid in Roost v0.2.0, so Dunlin only lists the find key in its shortcuts as "Find in the loaded rows". The editor's ⌘F is unchanged, since the key follows focus.
- 11.7: "Filter by this value" is in each cell's context menu in a table's data tab, one item per condition (`Filter: name ≠ 'Grace'`), after the grid's own Copy, Freeze and Hide. The menu offers the same conditions as before (`choicesFor`). The toolbar's "Filter by value" button, which stood in until the grid had a cell menu, is gone, and `ValueFilter.tsx` is now `ConditionChips.tsx`.
- 11.12 (Roost side, in Dunlin): Dunlin's own copy of the Vim loader (`features/editor/vimMode.ts`) is gone; the SQL editor uses `loadVim` and `onVimSave` from `@roost/editor`. Two copies would have each set the single global `CodeMirror.commands.save`, so whichever loaded last would take `:w` from the other's editors. The cursor text also comes from Roost (`cursorInfo`, `describeCursor`); Dunlin keeps only the status bar's store. Dunlin's `CodeEditor` wrapper (the cell viewer's editor) passes the user's `editorKeymap`, so Vim mode applies to every CodeMirror editor in the app. Redis value inputs are plain text areas and stay so. The task stays open for Whimbrel's setting (see the prompt given for its repository).
## Decisions to record

Recorded: D-049 (11.8), D-050 (11.19), D-051 (11.22), D-052 (11.25–11.28), D-053 (11.3, 11.9), D-054 (11.12). When the work confirms them, add entries for the rest: grid layout controlled by the app and saved per table in `localStorage` (11.3, 11.9); column conditions as bound parameters beside the raw filter (11.8); the query timeout enforced by the session manager through cancel (11.19); unlocking writes by reconnecting, never saved (11.22); Vim mode in the shared editor (11.12); the open tabs list shared through Roost, and the open connections bar (11.25, 11.26).

## Acceptance criteria

- The selection summary is exact for 64-bit integers and never freezes the UI on a full result.
- Find, hide, freeze, reorder and transposed view work in table data and query results, and in Whimbrel after its tag bump.
- A value containing `%`, `_` or a quote filters exactly that value on all three SQL databases.
- A table's layout and its presets survive closing the table and restarting the app.
- Vim mode is off by default, can be turned on in Dunlin and Whimbrel, and every app shortcut except Escape-to-cancel works in it.
- A query past its connection's timeout is cancelled on the server and reported as a timeout, on every SQL driver.
- Ending a server session needs confirmation, is refused for the app's own sessions and on read-only connections.
- Preview affected rows shows the same rows the write would change for every accepted form, and is disabled with a reason for the rest.
- Unlocking writes never persists: after a restart the connection is read-only again.
- With several connections open, any of them and any of their tabs can be reached without the sidebar, by mouse and by keyboard.
- Whimbrel and Dunlin use the same `OpenTabsList` from Roost.

## Manual smoke

1. Select a numeric column of a large table and read the summary; select everything and check the UI stays responsive.
2. Filter a table by a cell value with `%` in it, save it as a preset, restart, apply the preset.
3. Paste a PostgreSQL URL with `sslmode=require` into a new connection; copy it back and check it has no password.
4. Set a 2-second timeout and run `SELECT pg_sleep(10)`; open Sessions from another connection while it runs.
5. Turn on Vim mode, edit and run a query with ⌘Enter, save with `:w`.
6. Unlock a read-only connection, run an `UPDATE` after previewing its rows, lock it again.
7. Open three connections with several tabs each; move between them with ⌘1–⌘3, then find a table tab of another connection with ⌘E.
