# Architecture

How Antares SQL is put together: processes, layers, and the paths data takes through them.
For commands, conventions and gotchas see [AGENTS.md](AGENTS.md); for UI guidelines see [DESIGN.md](DESIGN.md).

## Bird's-eye view

Antares is an Electron app with three kinds of JavaScript contexts:

```mermaid
flowchart LR
   subgraph Renderer["Renderer process (Vue 3)"]
      C[Components] --> S[Pinia stores]
      C --> A[ipc-api]
      S --> A
   end
   subgraph Main["Main process (Node)"]
      H[ipc-handlers] --> CL[Engine clients]
      CL --> D[(Database drivers)]
   end
   subgraph Workers["Worker threads"]
      E[exporter.js]
      I[importer.js]
      K[copier.js]
   end
   A -- "ipcRenderer.invoke" --> H
   H -- "events (query-log, exceptions, shortcuts)" --> C
   H -- "new Worker()" --> E & I & K
   E & I & K -- "own client connection" --> D
```

- **Main process** ([src/main/](src/main/)): owns every database connection, the native menu and shortcuts, file dialogs and the auto-updater. It knows nothing about the UI.
- **Renderer process** ([src/renderer/](src/renderer/)): a single Vue app in one window. It never talks to a database directly: everything goes through IPC.
- **Worker threads** ([src/main/workers/](src/main/workers/)): SQL dumps, imports and copies between connections, which can run for minutes and must not block the main process. Each worker opens its own client connection. DuckDB opens a file only once per process, so its transfers run in main ([LocalTransfer.ts](src/main/workers/LocalTransfer.ts)): the queries still run on threads of the driver.
- **Common code** ([src/common/](src/common/)): types, engine customizations, data type catalogs and pure helpers shared by all three.

The renderer runs with `nodeIntegration: true` and `contextIsolation: false`, so it can `require('electron')` and Node modules (it uses `electron-store` directly for persistence). The trust boundary is therefore the window itself: the main process checks that IPC calls come from the app frame (`validateSender`).

## Main process

### Main startup

[main.ts](src/main/main.ts) takes the single-instance lock, registers all IPC handlers ([ipc-handlers/index.ts](src/main/ipc-handlers/index.ts)), builds the native menu ([ShortcutRegister.ts](src/main/libs/ShortcutRegister.ts)) and creates the window. In development the window loads the webpack dev server (`localhost:9080`), in production `dist/index.html`.

App shortcuts are **native menu accelerators**: the menu item sends an IPC event (`run-or-reload`, `open-new-tab`, `select-tab-3`, ...) to the renderer, where the component that owns the action listens for it.

### IPC layer

There is one handler module per domain (`tables`, `views`, `routines`, `schema`, `users`, ...), each receiving the shared registry of open connections:

```ts
const connections: Record<string, DatabaseClient> = {}; // keyed by connection uid
```

[handle.ts](src/main/ipc-handlers/handle.ts) wraps the handlers (a few older ones, like `raw-query` and `export`, still do the same by hand): it rejects foreign senders and turns the result into the envelope `{ status: 'success' | 'error', response }`, so exceptions never cross IPC as rejections. Handlers are thin: they pick the client by `uid` and call one method on it.

### Database layer

```text
ipc-handlers ──► DatabaseClient (contracts.ts)
                    │
                    ├─ clients/<Engine>Client.ts      introspection, queries, multi-step DDL
                    └─ db/engines/<engine>/
                          <Engine>Dialect             identifier quoting, literals
                          <Engine>Ddl                 pure CREATE/ALTER/DROP builders → SQL strings
                          <Engine>Connections         pool / single connection, tab transactions, keepalive
                          <Engine>Parsers             pure parsers of server metadata
                          index.ts                    Engine (client + exporter + importer factories)
```

- [EngineRegistry.ts](src/main/libs/db/EngineRegistry.ts) maps client codes (`mysql`, `maria`, `pg`, `sqlite`, `firebird`, `mssql`) to an `EngineDefinition`. It is the only place that knows which engines exist. The implementation of an engine (`engines/<engine>/index.ts`) is imported with its driver at the first use (`loadEngine()`, `createClient()`), so the app starts without any driver in memory.
- [contracts.ts](src/main/libs/db/core/contracts.ts) splits the client API in two: `DatabaseClient` (what every engine has) and **capabilities** (`routines`, `schedulers`, `users`, `userTypes`, ...), optional interfaces an engine declares with `implements`. Handlers call them through `requireCapability()`, which throws `UnsupportedCapabilityError` instead of reaching a stub.
- `QueryBuilder` builds one query per instance; `QueryDialect` and the `*Ddl` classes are pure (input → SQL string), which is what the SQL snapshot tests pin.
- `SshTunnel` opens one tunnel per client, shared by the pool, the query tabs and the workers. It checks the server's host key with the verifier main registers ([sshHostKeys.ts](src/main/libs/db/core/sshHostKeys.ts), trust on first use): fingerprints the user trusted are kept in `known_hosts.json` ([sshKnownHosts.ts](src/main/libs/misc/sshKnownHosts.ts)), an unknown or changed key is confirmed by the user in the renderer ([ModalSshHostKey.vue](src/renderer/components/ModalSshHostKey.vue), `ssh-host-key-request` / `ssh-host-key-response`, refused after 5 minutes without an answer), a refused one ends the opening at once. Without a registered verifier (tests) any key is accepted; workers never open tunnels of their own. `ConnectionLease` lends a pooled connection for `raw()` and gives it back on `release()`.

The clients are being moved piece by piece from the monolithic `clients/*Client.ts` into `db/engines/`: new code goes into the engine pieces.

### Query execution

`raw-query` (in [schema.ts](src/main/ipc-handlers/schema.ts)) runs a whole editor script: the client splits it into statements, runs them on the connection bound to the query tab (so a tab can keep a transaction open when autocommit is off), and returns one `QueryResult` per statement with rows, field metadata and foreign keys. Every executed statement is also sent to the renderer as a `query-log` event for the debug console.

### Export and import

`export` / `import-sql` start a `Worker` on `dist/exporter.js` / `dist/importer.js`. The worker gets connection params and options through `workerData`, creates its own client with the engine's exporter or importer, and posts progress messages that the handler forwards to the renderer. Workers can't load `electron`: they log with [workerLog.ts](src/main/workers/workerLog.ts).

`copy-schema` copies a schema to another connection of the same engine: the exporter of the source writes into the importer of the destination ([SchemaCopy.ts](src/main/libs/copy/SchemaCopy.ts), in `dist/copier.js`), through a stream that keeps the reading at the pace of the writing, so memory doesn't grow with the rows. Before anything is written, [prepareCopy.ts](src/main/libs/copy/prepareCopy.ts) compares the two schemas in main: objects already in the destination are returned as conflicts, and only the ones the user accepted are replaced. The first error or a cancel stops both sides and removes what the copy created (a rollback in PostgreSQL and SQLite, one `DROP` per object elsewhere).

To another engine no SQL is translated: the tables go through a model.

1. The `SchemaReader` of the source engine ([SchemaReader.ts](src/main/libs/db/core/SchemaReader.ts)) reads the tables into a `ModelSchema` ([conversion.ts](src/common/interfaces/conversion.ts)): types by kind, defaults, keys, indexes.
2. [convertSchema.ts](src/common/libs/conversion/convertSchema.ts), pure, turns it into the tables of the destination by its `ConversionRules` (`conversion` in the customizations), with the list of the `Difference`s. Where the answer depends on the rows (longest text, digits of a number, invalid dates) it asks for *facts*, that the reader measures with one query per table; they are only counts and sizes, never values.
3. `preview-copy` ([prepareDataCopy.ts](src/main/libs/dataCopy/prepareDataCopy.ts)) does both without writing anything. The window shows the differences and converts again by itself, with the same function, at every choice of the user.
4. `copy-schema` with the facts and the choices starts [DataCopy.ts](src/main/libs/dataCopy/DataCopy.ts) in `dist/copier.js` (in main with DuckDB): rows are read with the stream of the exporter of the source, normalized by the reader, and written by the `SchemaWriter` of the destination, that only renders SQL. Rows go in blocks, then numbering, indexes, foreign keys; the rows written are counted. A refused block is written again in halves, to tell the row that fails.

An SQL file for another engine follows the same steps without a connection to the destination: `preview-copy` gets a `targetClient`, and `export` with `convertTo` runs [ConvertedExporter.ts](src/main/libs/exporters/sql/ConvertedExporter.ts) in `dist/exporter.js`. The `SchemaWriter` is loaded from `engines/<engine>/script.ts`, that has the dialect and the writer but no driver, and renders for the oldest supported version. Rows are read by the class the copy uses ([ConvertedRows.ts](src/main/libs/dataCopy/ConvertedRows.ts)). Each engine adds what its scripts need around the statements: session settings, `GO` batches, `SET TERM` blocks, a transaction. DuckDB checks a foreign key to the same table at every statement, so its rows are written parents first ([ParentsFirst.ts](src/main/libs/dataCopy/ParentsFirst.ts)).

A copy can also create its destination, an SQLite or DuckDB file: `copy-schema` with `newFile` goes through [newDatabaseFile.ts](src/main/libs/copy/newDatabaseFile.ts), that creates the file, opens a client only for this copy, and closes it at the end. The file is removed if the copy failed or was stopped.

### Comparison of schemas and migration script

`compare-schemas` reads the structure of two schemas (a *snapshot* each, from the `SnapshotReader` of the engine) and the window compares them with the pure code of [common/libs/schemaDiff/](src/common/libs/schemaDiff/): changing the options, saying that a column has a new name or swapping the sides needs no other reading. For the differences the user chose, `write-migration` reads the destination again, checks that its objects are still the compared ones, and writes the script with the `MigrationWriter` of the engine ([MigrationWriter.ts](src/main/libs/db/core/MigrationWriter.ts)). The script is a text for a query tab: nothing runs it but the user. SQLite and DuckDB change little of a table that is there: their scripts create it again and copy its rows.

`check-rows` tells before the script which changes the rows of the destination would stop: it counts empty values, duplicates, orphans, values that don't fit, with the queries of the `RowCheckWriter` of the engine ([RowCheckWriter.ts](src/main/libs/db/core/RowCheckWriter.ts)). Only the counts leave the server.

### AI agents

Gated by the `ai_enabled` setting (on by default, read by main at every prompt; each connection must allow the agent), [AgentSessionManager](src/main/libs/ai/AgentSessionManager.ts) keeps one session per workspace, started on its first `ai-prompt`. A session ([acpSession.ts](src/main/libs/ai/acp/acpSession.ts), the only code that speaks the Agent Client Protocol) spawns the user's agent CLI and talks JSON-RPC with it on stdio. Antares is the ACP client: it declares no filesystem or terminal capability and rejects permission requests for any tool that isn't one of its own ([permissionPolicy.ts](src/main/libs/ai/acp/permissionPolicy.ts)). That policy is not a security boundary: it judges the title and kind the agent declares, and an agent can run its native tools without asking. What limits an agent is how it is launched (presets start it without its built-in tools, presets known to run native tools unasked are refused as `unsafe`), the missing filesystem and terminal capabilities and the absence of any tool that runs SQL; the agent process itself runs with the user's rights, in an empty working folder (user cache on Linux, temp folder elsewhere). In `session/new` it hands the agent an MCP server ([antaresMcpServer.ts](src/main/libs/ai/mcp/antaresMcpServer.ts)), served on `127.0.0.1` with a per-session bearer token. Its tools read the structure through a `StructureReader`, filtered by the connection's AI policy (`ConnectionParams.ai`, [aiPolicy.ts](src/common/libs/aiPolicy.ts), off by default). Per-agent launch options live in [aiAgentPresets.ts](src/common/libs/aiAgentPresets.ts) (e.g. Claude is started without its built-in tools and user settings). Session updates reach the renderer as `ai-session-event`: the [aiChat](src/renderer/stores/aiChat.ts) store folds them into a chat per workspace with the pure [chatModel.ts](src/renderer/libs/ai/chatModel.ts), sends prompts with the workspace context ([promptContext.ts](src/renderer/libs/ai/promptContext.ts): engine, schema, active query tab) and [WorkspaceAiPanel.vue](src/renderer/components/WorkspaceAiPanel.vue) shows it as a sidebar (`Ctrl+Shift+A`; agent selector, `@table` mentions sent as context and `/` commands declared by the agent, [mentions.ts](src/renderer/libs/ai/mentions.ts)). The settings list the configured agents; *Test* starts one without a prompt ([testAgent.ts](src/main/libs/ai/acp/testAgent.ts), `ai-test-agent`); agent markdown goes through [agentMarkdown.ts](src/renderer/libs/ai/agentMarkdown.ts), which drops raw HTML, images and non-http(s) links. The agent never runs SQL: its tab tools (`list_tabs`, `read_tab`, `open_query_tab`, `write_to_tab`, `request_tab_access`, `propose_change`, `get_tab_result`, `set_chart`, [tabTools.ts](src/main/libs/ai/mcp/tabTools.ts)) reach the renderer through a request/response bridge ([tabBridge.ts](src/main/libs/ai/tabBridge.ts): `ai-tab-request` / `ai-tab-response`), answered by [tabActions.ts](src/renderer/libs/ai/tabActions.ts). A query tab carries an `ai` state only while the agent has access to it (tabs it opened, or granted by the user from the tab menu or a `request_tab_access` card); revoking access drops the state and the tab is a plain query tab again. Writes carry the content version read before ([textVersion.ts](src/common/libs/textVersion.ts)), so a write over the user's later edits is refused. `get_app_help` ([help.ts](src/main/libs/ai/mcp/help.ts)) answers questions about Antares itself by topic: the static text is in English, the rest is generated from the running app (shortcuts in use with the user's changes, engine features from the customizations, version and packaging), injected as a `HelpEnvironment` ([helpEnvironment.ts](src/main/libs/ai/helpEnvironment.ts)) so tests run without Electron.
The built-in **Ollama** agent (`kind: 'ollama'`, [ollamaSession.ts](src/main/libs/ai/builtin/ollamaSession.ts)) is not an ACP process: Antares runs the agent loop itself against Ollama's `/api/chat`, with the same MCP tools served in process, and emits the same session updates. [startAgentSession.ts](src/main/libs/ai/startAgentSession.ts) picks the session type; the model must declare tool support (`/api/show`).
Model choice: sessions report their models as `models` events (ACP: the session config option of category `model`, [modelOptions.ts](src/main/libs/ai/acp/modelOptions.ts); Ollama: installed models with tool support). The chat saves the choice in the agent's `model`; the manager switches it in the live session at the next prompt (`setModel`, the conversation goes on) and a new session starts with it.
Chat history: the store saves each chat at the end of its turns in `ai-chats.json` (the last 50, per connection, [chatHistory.ts](src/renderer/libs/ai/chatHistory.ts); setting `ai_save_chats`, on by default). The panel lists them; a reopened chat restores its items (nothing pending) and its conversation goes to the next session as a transcript, like after an agent switch. Running SQL of an AI tab first shows [ModalAiRunConfirm](src/renderer/components/ModalAiRunConfirm.vue): a summary from [sqlStatementSummary.ts](src/common/libs/sqlStatementSummary.ts) (editor scanner, not regexes), and destructive statements need the object name typed. Spec and phases: [docs/superpowers/specs/2026-12-01-ai-agent-design.md](docs/superpowers/specs/2026-12-01-ai-agent-design.md).

## Renderer

### Renderer startup

[index.ts](src/renderer/index.ts) creates the Vue app with Pinia, vue-i18n, FloatingVue and the app directives (`v-mask`, `v-button`, `v-tablist`), then installs the global accessibility helpers (input modality, dropdown keyboard navigation, F6 regions, form labels) and the listeners for main process events (exceptions, query logs).

### Component tree

```text
App.vue
├─ TheTitleBar
├─ TheSettingBar                     connections sidebar (folders, drag and drop)
├─ Workspace  × every saved connection (v-show: only the selected one is visible)
│  ├─ WorkspaceEditConnectionPanel   when not connected
│  ├─ WorkspaceExploreBar            database tree
│  │  └─ WorkspaceExploreBarSchema × schema   tables, views, triggers, routines, ...
│  ├─ tab bar (Draggable) + WorkspaceTabsContext
│  └─ one component per tab, chosen by tab.type
│     ├─ WorkspaceTabQuery           QueryEditor (CodeMirror) + WorkspaceTabQueryTable or WorkspaceTabQueryChart
│     ├─ WorkspaceTabTable           table/view data, paginated, + WorkspaceTabQueryTable
│     ├─ WorkspaceTabNew* / WorkspaceTabProps*   create / edit tables, views, triggers, routines, ...
│     ├─ WorkspaceTabSchemaDiagram
│     └─ WorkspaceTabSchemaDiff      (comparison of two schemas: …Side, …List, …Detail, …Text)
├─ WorkspaceAddConnectionPanel
├─ TheFooter, TheNotificationsBoard, TheScratchpad
└─ app-level modals (ModalSettings, ModalAllConnections, ModalExportSchema, ...)
```

Things worth knowing:

- **Workspaces and tabs stay mounted.** Switching connection or tab toggles visibility; it doesn't recreate components. This keeps editor state and results, but means components must clean up global listeners (`window`, `ipcRenderer`) in `onBeforeUnmount`, and must check `isSelected` before reacting to global shortcuts, since every mounted workspace receives them.
- **The result grid** ([WorkspaceTabQueryTable.vue](src/renderer/components/WorkspaceTabQueryTable.vue)) renders through [BaseVirtualScroll.vue](src/renderer/components/BaseVirtualScroll.vue): only the visible rows plus a margin are mounted as `WorkspaceTabQueryTableRow`, so result sets with hundreds of thousands of rows are fine as long as per-row work stays O(1) (selection lookups go through a `Set`).
- **Result charts** ([WorkspaceTabQueryChart.vue](src/renderer/components/WorkspaceTabQueryChart.vue)): a second view of the result sets already loaded (Grid | Chart never runs the query again), drawn with ECharts (only the modules registered in [libs/charts/echarts.ts](src/renderer/libs/charts/echarts.ts)). The logic is pure: [chartConfig.ts](src/common/libs/charts/chartConfig.ts) (proposed chart, column checks), [buildChartOption.ts](src/renderer/libs/charts/buildChartOption.ts) (rows → option, first 1,000 rows). The `ChartConfig` (type and column names, never values) lives in `tab.chart` with `tab.resultView`, is copied into saved queries (`ConnectionNote.chart`) and written in `.sql` files as a trailing `-- antares:chart {json}` comment ([chartComment.ts](src/common/libs/charts/chartComment.ts)). Series colors are the theme tokens `chart-series-1…8`.
- Component naming: `Base*` generic building blocks, `The*` singletons, `Modal*` dialogs, `Workspace*` per-connection UI.

### State

Pinia stores in [src/renderer/stores/](src/renderer/stores/):

| Store | Holds | Persisted in (electron-store) |
|---|---|---|
| `workspaces` | per connection: status, structure (schemas → tables, routines, ...), tabs, breadcrumbs, customizations, data types | `tabs` (open tabs) |
| `connections` | saved connections, folders, sidebar order | `connections` (encrypted) |
| `settings` | preferences, shortcuts | `settings`, `shortcuts` |
| `themes` | installed themes, active theme | `themes` |
| `history` | executed queries per connection | `history` |
| `scratchpad` | notes | `notes` |
| `application` | modals, update status, app-wide UI state | `settings` |
| `console`, `notifications`, `schemaExport` | transient UI state | — |

`workspaces` is the hub: components read their workspace with `getWorkspace(uid)` and change it only through store actions (`newTab`, `changeBreadcrumbs`, `refreshStructure`, ...).

Connection credentials are encrypted with a key kept in the renderer's `localStorage` and protected with Electron `safeStorage`.

### Talking to the main process

[src/renderer/ipc-api/](src/renderer/ipc-api/) has one static class per handler module. Each method is a typed `ipcRenderer.invoke('<kebab-case-channel>', unproxify(params))`: `unproxify` strips Vue proxies, which can't be cloned across IPC. Callers check `status` in the returned envelope and show `response` in a notification on error.

### Engine differences in the UI

The renderer never branches on the client code. Each engine has a `Customizations` object ([src/common/customizations/](src/common/customizations/)) merged over the defaults: feature flags (`triggers`, `schedulers`, `materializedViews`, ...), SQL dialect for the editor and formatter, identifier wrapper, routine call templates. Components read `workspace.customizations.<flag>`. [capabilities.spec.ts](tests/unit/clients/capabilities.spec.ts) checks that every flag turned on has the matching client capability.

### Editor, themes, accessibility

- **Code editors**: CodeMirror 6, set up in [src/renderer/libs/editor/](src/renderer/libs/editor/). `QueryEditor.vue` adds the SQL dialect and schema-aware completion from the workspace structure; `BaseTextEditor.vue` is used for JSON, XML, Markdown, ... cell content.
- **Themes**: validated JSON ([src/common/themes/](src/common/themes/)) applied by the `themes` store as CSS variables on `#wrapper`, over the built-in dark/light tokens in [scss/themes/](src/renderer/scss/themes/). Editor colors are part of the theme. Spectre.css is vendored and tokenized in [scss/spectre/](src/renderer/scss/spectre/).
- **Accessibility and RTL**: building blocks are listed in [AGENTS.md](AGENTS.md#accessibility). RTL CSS is generated at build time by `postcss-rtlcss`.
- **i18n**: one file per locale in [src/renderer/i18n/](src/renderer/i18n/), `en-US` is the reference and the fallback.

## Walkthrough: opening a table

1. Clicking a table in `WorkspaceExploreBarSchema` calls `workspaces.newTab({ type: 'temp-data', elementName, schema })` and updates the breadcrumbs.
2. `Workspace` renders a `WorkspaceTabTable` for the new tab, which calls `Tables.getTableData()` (and `getTableApproximateCount()` for the pager) from ipc-api.
3. In main, the `tables` handlers look up `connections[uid]` and call the engine client, which builds the `SELECT` with its `QueryBuilder` and dialect and runs it on its pool.
4. The envelope comes back; `WorkspaceTabTable` passes the rows and fields to `WorkspaceTabQueryTable`, which assigns each row an internal `_antares_id` and renders the visible window.
5. Editing a cell emits `update-field` up to the tab; [useResultTables](src/renderer/composables/useResultTables.ts) (shared by query and data tabs) calls `Tables.updateTableRows()` and, on success, the grid patches its local copy of the row with `applyUpdate()` (no reload). Edits saved together and deletions go through the same module, [rowChanges.ts](src/main/libs/rowChanges.ts), that finds the rows and counts them before changing them.

## Build and tests

- webpack has three configs (`main`, `renderer`, `workers`) that output to `dist/`; electron-builder packages `dist/` with the external `node_modules` (DB drivers, `better-sqlite3` prebuilds).
- Tests run inside Electron's Node runtime:
  - **unit** ([tests/unit/](tests/unit/)): no I/O. SQL snapshots of every client, introspection replayed from recorded fixtures, IPC handlers with a fake `ipcMain`, renderer libraries.
  - **integration** ([tests/integration/](tests/integration/)): real databases from [docker/](docker/).
  - **e2e / packaged** ([tests/app.spec.ts](tests/app.spec.ts), [tests/packaged/](tests/packaged/)): Playwright against the compiled or packaged app. [scripts/appDriver.js](scripts/appDriver.js) drives the compiled app by hand for manual checks.
