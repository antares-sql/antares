# AGENTS.md

Guide for AI agents (and humans) working on **Antares SQL**, a cross-platform SQL client (Electron + Vue 3 + TypeScript).
Engines: MySQL/MariaDB, PostgreSQL, SQLite, Firebird SQL, SQL Server, DuckDB.
See also [ARCHITECTURE.md](ARCHITECTURE.md) (processes and layers), [CONTRIBUTING.md](CONTRIBUTING.md) (contributor guide), [DESIGN.md](DESIGN.md) (UI guidelines).

## Stack

| Area | Tech |
| --- | --- |
| Shell | Electron 45 (`@electron/remote`, `nodeIntegration: true`, `contextIsolation: false`) |
| UI | Vue 3.5 (`<script setup lang="ts">`), Pinia, vue-i18n, Spectre.css (vendored in `src/renderer/scss/spectre/`) + SCSS, CodeMirror 6 |
| Bundling | webpack 5 (configs: main, renderer, workers), `ts-loader`, `babel-loader`, `vue-loader` |
| Language | TypeScript 5.8 (project-local, non-strict) |
| Persistence | `electron-store` (settings, connections; credentials encrypted via `safeStorage`) |
| DB drivers | `mysql2`, `pg` + `pg-query-stream`, `better-sqlite3`, `node-firebird`, `mssql` (tedious), `@duckdb/node-api`, SSH tunnels via `@fabio286/ssh2-promise` |
| Packaging | electron-builder (config in `package.json` → `build`) |
| Tests | Vitest unit + integration, Playwright e2e ([tests/app.spec.ts](tests/app.spec.ts), minimal) and packaged-app smoke tests |

## Layout

```text
src/main/                 Electron main process
  main.ts                 Window creation, single-instance lock, lifecycle
  ipc-handlers/           One file per domain; `ipc` injected (default ipcMain).
                          handle.ts: `handle(channel, fn)` = sender check + success/error envelope
  libs/
    clients/              BaseClient + one class per engine (introspection/DDL; being split into db/)
    db/                   Target architecture of the clients refactor
      EngineRegistry.ts   One entry per engine: client codes + lazy load() of engines/<engine>/index.ts (client factory +
                          optional exporter/importer). Never import an engine or a driver statically from outside:
                          drivers, faker and the AI SDKs load at first use (tests/unit/main/startupModules.spec.ts)
      core/               QueryBuilder (one per query, no shared state), QueryDialect (pure SQL rendering),
                          DdlGenerator, contracts.ts (client interfaces), formatValue.ts,
                          SshTunnel (one per client, shared by pool/tabs/workers), ConnectionLease
      engines/<engine>/   <Engine>Dialect: quoting, literals, JSON comparison
                          <Engine>Ddl: pure CREATE/ALTER/DROP builders (client only executes; multi-step ops
                          like alterTrigger stay in the client)
                          <Engine>Connections: pool/single connection, tab transactions, running query ids,
                          keepalive; raw() borrows via acquire(), frees with lease.release()
                          <Engine>SchemaReader / SchemaWriter: tables to and from the common model of common/interfaces/conversion.ts
                          <Engine>SnapshotReader: structure of a schema for a comparison (common/interfaces/schemaDiff.ts)
                          <Engine>MigrationWriter: script of the differences between two snapshots (order and dependencies in core/MigrationWriter.ts)
                          <Engine>RowCheckWriter: queries that count the rows a script would stop for (core/RowCheckWriter.ts)
                          <Engine>Parsers: pure parsers of server metadata (SHOW CREATE, pg_get_functiondef...)
    exporters/ importers/ Dump/import logic run in worker threads. Importers extend ScriptImporter
                          (split by common/libs/sqlScanner, the editor splitter; COPY data streamed)
    misc/                 validateSender (IPC origin check), ipcLogger
    ai/                   AI agents: acp/ = ACP client (process, session, permission policy),
                          mcp/ = Antares MCP server (structure tools, localhost HTTP + token), AgentSessionManager
    copy/                 Copy of a schema to another connection: prepareCopy.ts (checks and conflicts, in main), newDatabaseFile.ts, SchemaCopy.ts
                          (exporter piped into the importer)
    dataCopy/             Copy of the tables to another engine: prepareDataCopy.ts (preview, checks), DataCopy.ts (rows, keys, indexes),
                          ConvertedRows.ts (reading of the rows, shared with the SQL file for another engine: exporters/sql/ConvertedExporter.ts)
    schemaDiff/           Comparison of two schemas: readSchemas.ts (reads both, the rest is in common/libs/schemaDiff), writeMigration.ts (script for the destination), checkRows.ts (rows that would stop it)
  workers/                exporter.ts / importer.ts / copier.ts (worker_threads entries, own webpack config) over transferTask.ts;
                          LocalTransfer.ts runs the same tasks in main (engines with `transfersInMain`: DuckDB)
src/renderer/             Vue app (index.ts, App.vue)
  components/             SFCs, prefixes Base*, The*, Modal*, Workspace*, WorkspaceTab*, SettingBar*
  stores/                 Pinia (workspaces.ts is the core: connections, tabs, structure)
  ipc-api/                Static classes wrapping ipcRenderer.invoke, one per ipc-handlers file
  composables/ libs/ scss/ i18n/ (one file per locale, en-US is the reference)
src/common/               Shared main/renderer: interfaces/ (antares.ts holds most types),
                          customizations/ (per-engine flags over defaults.ts), data-types/, fieldTypes.ts, shortcuts.ts, libs/
scripts/                  duckdbBindings.js (electron-builder beforePack hook), devRunner.js, devtoolsInstaller.js, translationCheck.ts, vitest.js (Vitest inside Electron),
                          compose.js (docker or podman compose)
tests/
  unit/                   Vitest, no I/O. clients/sqlGeneration.spec.ts = SQL snapshots of every client
  integration/            Against the docker DBs (pin known unfixed bugs with `it.fails`)
  fixtures/introspection/ Recorded rows + expected outputs, replayed offline by clients/introspection.spec.ts
  helpers/                rawRecorder (record/replay raw()), offlineClient
  packaged/               Packaged-app smoke tests
  release/                Release check on the packaged app: upgrade from the last published stable/beta
                          (portable builds driven over CDP, data seeded by the old app) + per-engine e2e
docker/                   Test DBs (MySQL, MariaDB, PostgreSQL, Firebird, SQL Server) + SSH server, non-standard
                          ports; docker-compose.legacy.yml = oldest supported versions (local only)
packaging/aur/antares-sql-bin/  AUR PKGBUILD (repackages the .deb), published by .github/workflows/aur-publish.yml
```

**Path aliases** (keep [tsconfig.json](tsconfig.json) `paths` and each `webpack.*.config.js` `resolve.alias` in sync): `common/*` → `src/common/*`; `@/*` → `src/renderer/*` (renderer); `src/*` → `src/*` (rare).

## How a feature flows

Component → static method in `src/renderer/ipc-api/*.ts` → `ipcRenderer.invoke('<kebab-case-event>', unproxify(params))` → handler in `src/main/ipc-handlers/*.ts`: `handle(channel, params => connections[params.uid].<method>(params))` → client method in `src/main/libs/clients/<Engine>Client.ts`. The renderer receives `{ status: 'success' | 'error', response }`.

Rules:

- Everything above the client class is **client-agnostic**. The renderer never branches on `client === '...'`: add a flag or value to `Customizations` (`common/customizations/<engine>.ts`, e.g. `sqlDialect`, `formatterLanguage`, `connectionString`, `procedureCall`/`functionCall`, `elementsWrapper`) and read `workspace.customizations`. MariaDB has `mariaCustomizations` (inherits MySQL). Routine calls: `common/libs/routineCalls.ts`; literals: `escapeAndQuote()` in `common/libs/sqlUtils.ts`.
- In main, SQL values go through the engine dialect (`client.dialect.quoteString()`, `blobLiteral()`, ... or `formatValue()` for UI values): no `sqlEscaper` or engine `switch`es in handlers.
- Client contract: [contracts.ts](src/main/libs/db/core/contracts.ts). `DatabaseClient` = what every engine has; optional features are **capability** interfaces (`RoutinesCapability`, ...) declared with `implements`, called via `requireCapability(client, 'routines')` (throws `UnsupportedCapabilityError`). No "not implemented" stubs in `BaseClient`. [capabilities.spec.ts](tests/unit/clients/capabilities.spec.ts) checks every customization-enabled feature is implemented.
- A new capability usually touches: clients → ipc handler → ipc-api → store/component → customizations flag → i18n.
- New engine: client (+ Dialect, Ddl, Connections, Parsers in `db/engines/<engine>/`) → `engines/<engine>/index.ts` → `EngineRegistry.ts` → customizations + data types → record introspection fixtures.
- AI agents learn the app from `get_app_help` ([help.ts](src/main/libs/ai/mcp/help.ts)). Shortcuts and engine features are generated; the static text (window areas, settings sections, AI agents, support) is not: update it when a user-visible feature, settings section or main area is added, moved or removed. Customization flags worth telling users go in `FEATURES`.
- Long-running export/import runs in `src/main/workers/*` (`dist/exporter.js`, `dist/importer.js`). Workers can't load `electron`: log with `workers/workerLog.ts` (`electron-log/node`), pass `app` data via `workerData`.

## Commands

```bash
npm install                  # no native rebuild needed
npm run debug                # clean dist + Vue devtools + debug-runner
npm run debug-runner         # dev server :9080 + main/workers watch + electron (--inspect=9222, --remote-debugging-port=9223)
npm run compile              # production webpack builds into dist/
npm run build                # compile + electron-builder (output in build/)
npm run build:linux:docker   # Linux deb + AppImage in a container from any OS (extra args → electron-builder)
npm run lint / lint:fix      # eslint + stylelint (also husky pre-commit)
npm run translation:check -- it-IT   # missing keys vs en-US
npm test                     # unit tests (= test:unit; test:unit:watch)
npm run test:db:up / down    # start (waits healthy, loads missing sample DBs; ANTARES_TEST_NO_SAMPLES=1 skips, as CI) / remove test DBs
npm run test:db:samples      # (re)load samples (sakila, pagila, chinook...) + SQLite and DuckDB files in docker/samples
                             # args: mysql maria pg firebird sqlserver sqlite duckdb
npm run test:integration     # ANTARES_TEST_ENGINES=sqlite,pg to pick engines
npm run test:db:legacy:up    # oldest servers (MySQL 5.7, MariaDB 10.3, PG 11, Firebird 3, SQL Server 2017), other ports, no SSH;
npm run test:integration:legacy  # local only (also Actions → "Tests (oldest supported servers)"); test:db:legacy:down
npm run test:fixtures:record # re-record introspection fixtures after changing an introspection query (needs test DBs)
npm run test:e2e             # compile + playwright
npm run test:packaged        # compile + electron-builder --dir + playwright on the packaged app (externals, workers);
                             # test:packaged-dry reuses build/
npm run test:cell-editing    # text and highlight of a cell stay still when edited, on dist/ (compile first; also part of test:packaged).
                             # Run it after any change to the CSS of grids, cells, inputs or fonts
npm run test:grid-scrolling  # selection, keyboard, copy and editing of rows scrolled out of the rendered ones, on dist/ (also part of
                             # test:packaged). Run it after changing BaseVirtualScroll or the data grid
npm run test:release         # test:packaged + tests/release (needs test DBs, Windows for the upgrade part,
                             # gh CLI); test:release-dry reuses build/. Before a release: .claude/skills/release-check
node scripts/appDriver.js start --build   # drive the compiled app like a user (isolated profile; see .claude/skills/run-app)
                             # seed, open "Docker PostgreSQL", click, type, F5, ss; a11y: walk [n] [--shift], focus, ax-audit
npx tsc --noEmit -p .        # type check .ts only (.vue checked only by the Vue VS Code extension)
```

VS Code debugging: run `npm run debug`, then the **Electron: All** compound in [.vscode/launch.json](.vscode/launch.json) (attaches to 9222 main + 9223 renderer).

## Environment gotchas

- **Node** 22.15+ (webpack-dev-server 6; Electron 45, better-sqlite3 13 and VueUse 15 need 22.12); `.nvmrc` and CI use 22.
- **Native modules**: `better-sqlite3` is N-API with prebuilds for win/mac/linux x64+arm64, so no rebuild: no `postinstall`, `build.npmRebuild: false` (`install-app-deps` would compile it with node-gyp). No Linux `armv7l` (Electron 45 dropped it).
  - `cpu-features` (optional ssh2 dep) is aliased to `false` in main/workers webpack; if it fails to compile, delete `node_modules/cpu-features`.
  - ESM-only deps (electron-store 12, conf, pinia 4, VueUse 15, `@agentclientprotocol/sdk`) stay `externals` in main, loaded with `require()` (Node 24 supports `require(esm)`). TS uses `moduleResolution: node10` (ignores `exports`): map types exposed only there in `tsconfig.json` `paths` (like `conf`).
- **`ELECTRON_RUN_AS_NODE`** may be set in VS Code/Electron terminals (Electron starts as Node, `app` undefined); `devRunner.js` deletes it.
- **TypeScript**: VS Code's bundled TS 6.x defaults to strict and deprecates `baseUrl`, so tsconfig sets `"strict": false` and has no `baseUrl` (don't re-add). The code is not strict-null-safe: don't "fix" strictness errors unless asked.
- `validateSender` returns `true` on Windows (`TEMP HOTFIX`).
- **AI agents** ([ARCHITECTURE.md](ARCHITECTURE.md) → *AI agents*): main refuses prompts while `ai_enabled` is off (on by default; nothing runs until an agent is added and a connection opts in). ACP code stays in `ai/acp/` and imports only the SDK root (stable v1). Flatpak: agents run on the host via `flatpak-spawn --host` (`acp/flatpakHost.ts`, needs `--talk-name=org.freedesktop.Flatpak`), working folder in the app cache (sandbox `/tmp` is private). Snap: ACP agents refused with `agent-snap`; built-in Ollama works. Tests use the scripted agent [fakeAgent.mjs](tests/helpers/fakeAgent.mjs) (steps in `fakeAgentScripts.ts`).
- **Stored connections** are encrypted with a key cached in the renderer `localStorage`; losing it (e.g. two dev instances) resets them. Dev: *Settings → Data → Apply debug data* recreates connections to the docker DBs ([testConnections.ts](src/common/libs/testConnections.ts), shared with integration tests), including `SQLite <name>` and `DuckDB <name>` for the file samples, in the `Local file DBs` folder (`DuckDB showcase`: schemas, nested types, macros, sequences, 300,000 orders; `DuckDB in memory` queries the Parquet/CSV/JSON files of `docker/samples/duckdb/files`) and a `Docker legacy DBs` folder, plus notes, TODOs and saved queries with every chart type on the samples ([debugNotes.ts](src/renderer/libs/debugNotes.ts), uids `NDEBUG*`, replaced on each apply). Samples come from [antares-sql/test-databases](https://github.com/antares-sql/test-databases) (cached in gitignored `docker/samples/`); to change one, update that repo (try it with `ANTARES_TEST_SAMPLES_SOURCE=<local clone>`) and bump `SAMPLES_REF` in [sampleDatabases.js](scripts/sampleDatabases.js). Engines without schemas get separate databases: Firebird `samples.fdb` (`Docker Firebird samples`), SQL Server `Northwind`, `pubs`, `AdventureWorksLT`. SQL Server sa password: `Antares_Test1!` (policy rejects the shared one).
- **Containers**: npm scripts and tests call [scripts/compose.js](scripts/compose.js), never `docker` directly: it uses Docker or Podman (`ANTARES_CONTAINER_ENGINE` to choose), of the host when inside a Flatpak. A new variable read by a compose file goes in its `COMPOSE_ENV`. Setup: [CONTRIBUTING.md](CONTRIBUTING.md) → *Docker or Podman*.
- **Tests run inside Electron** ([scripts/vitest.js](scripts/vitest.js)): always use the npm scripts, never `npx vitest`.
- **Module interop**: webpack emits CommonJS, Vitest loads ESM, where `import * as x` is read-only and not callable. For CommonJS modules called/instantiated/mutated (moment, better-sqlite3, pg-query-stream...) use `import x = require('...')`; for classes use named imports (`import { EventEmitter } from 'events'`).
- **SQL Server** (client `mssql`): T-SQL splits into batches on `GO` lines only (`splitBatches` in `sqlScanner.ts`); a batch may return several result sets. Queries use `request.batch()` (not `sp_executesql`), so `#temp` tables and `SET` options persist; tabs with autocommit off and the importer use a single-connection pool. Never `USE` another DB on a pooled connection: use `EXEC [db].sys.sp_executesql`. `MAX` columns are distinct types (`NVARCHAR(MAX)`, `VARBINARY(MAX)`). The docker DB has `READ_COMMITTED_SNAPSHOT` on, like Azure SQL.
- **DuckDB** (client `duckdb`, preview): a file can be opened **once per process**, so every client of the same file, the exporter and the importer share one refcounted instance (`DuckDBConnections.ts`), never a worker thread; while it's open for writing no other program can open it. Import `@duckdb/node-api` only lazily (60+ MB library). One connection per query tab, a small pool for the app queries. An error **aborts the transaction**, even a second `BEGIN`. A `stream()` not read to the end blocks its connection until `closeSync()`. `ALTER TABLE` is limited: changes it refuses rebuild the table in a transaction. Nested values are shown in the text form DuckDB reads back (`DuckDBValues.ts`), not the driver's one. Constraint names are generated by DuckDB, the user's are ignored. Databases in memory are shared by `memoryId` (the connection uid), passed on by `getDbConfig()`. Each server extension has its own copy of OpenSSL: the configuration of the system is skipped (`openSslConfig.ts`), as its engines crash the process once two copies load them (Flatpak runtime).
  - npm installs the library only for its own platform: `scripts/duckdbBindings.js` downloads the one of the target architecture when packaging. It follows the host OS (`${platform}` in electron-builder is the host): build Linux packages from Windows with `build:linux:docker`.
- **File databases**: new file (`newDatabaseFile` + `createDatabaseFile` of the engine, never overwrites), in memory (`memoryDatabase`: only if tabs, export and import can share it, so not SQLite) and data files queried in place (`dataFiles` + the `dataFiles` capability: query, preview, table from file) are customization flags; helpers in `common/libs/fileDatabases.ts`, UI in `ConnectionDatabaseFile.vue` and `useDataFiles.ts`.
- **Parquet export** (`parquetExport` flag + capability, `useParquetExport.ts`): the engine writes all the rows of a table tab (filters, order, visible columns) or runs the statement of the shown result again on the connection of its tab; the other formats (`libs/exportRows.ts`) export only the rows in the grid. **Data summary** (`dataSummary`, `ModalDataSummary.vue`) works on the same rows. Both go through `runOnSource` (`ipc-handlers/tables.ts`), which refuses queries that change data (`changesData()`, also in a `WITH`): they would run twice. In DuckDB a failed or interrupted query aborts the transaction of the tab, so the syntax is checked on another connection and cancelling an export with manual commit asks first.
- **Attached databases** (`attachDatabases` flag + capability, `ModalAttachedDatabases.vue`, `common/libs/attachedDatabases.ts`): files and servers of other saved connections queried together with the connected database, read-only unless the engine has `editAttached` (SQLite, that has no read-only `ATTACH`). Saved as `attached` in the connection (a reference to the other connection, never its password) and attached at each connect. The ones that could not be attached stay in the tree (`WorkspaceExploreBarDetached.vue`), a click tries again. MySQL servers are attached with a `DATABASE`: without one, every function fails on a connection that uses one of their schemas. Their schemas are in the structure as `database.schema` (just `database` for the default one) with `attached` set: the UI offers nothing that changes the read-only ones (`isReadOnlySchema()`), never dumps them with the connected database (`getAttachedDatabase()`), and the AI agents never see them. In DuckDB they belong to the whole instance, and one that can't be reached breaks the catalog functions for every database: read those only through `catalogRows()`, which detaches it. In SQLite they belong to each handle: `SQLiteConnections.open()` gives new ones those of the main handle, and `pragma_*` functions take the database as their second argument (`"db".pragma_...` ignores it).
- **Extensions** (`extensions` flag + capability, `ModalExtensions.vue`): saved as `extensions` in the connection and loaded at each connect. DuckDB can't unload them: a removed one stays until the disconnection. The ones of the community are third-party native code: never downloaded without a click of the user (a connection can come from an imported file), only loaded if already on the computer.
- **Macros and sequences**: DuckDB macros are the `functions` capability, named by `functionTerm` (labels through `functionTermKey()`), with parameters and kind written in the editor (`functionHeaderInSql`). The catalog doesn't have the default values of the parameters: `_macroParameters()` reads them from the error of a wrong call, and fails rather than lose them. `sequences` (flag + capability, `WorkspaceTabPropsSequence.vue`) is ready for other engines. DuckDB can't alter a sequence: it's created again from its next value, removing and restoring the column defaults that use it. Never suggest or use `DROP … CASCADE` there: it drops the tables.
- **Schema of SQL dumps**: names are not qualified, so a dump goes in the schema chosen at import; with `includeSchema` it creates its schema and works in it. SQL Server has no current schema: names are qualified with `targetSchema`. PostgreSQL dumps must never leave the source schema in the `search_path` of a `DROP`, `INSERT` or `ALTER`: a name missing in the destination would be found there (`_withExtensions()` adds it only while creating objects, for the types of extensions). Test: `transferSchema.spec.ts`.
- **Schema of an SQL import**: `common/libs/scriptSchemas.ts` reads the schemas a script names (first MB, `read-script-schemas`): the ones it *sets* (`USE`, `search_path`, `CREATE SCHEMA`) can be left out to import elsewhere, qualified names can't and are never rewritten. With `destination: 'schema'` `ScriptImporter` checks every statement again and stops before one for a schema the user doesn't know of. A new statement that sets a schema or writes objects goes there, with a test. SQL Server has no choice: names without a schema go in the default one of the user (`getScriptSchema`).
- **A dump is whole or is not there**: `BaseExporter` writes a `.partial` file next to the chosen one and gives it its name only at the end, so an export that fails or is cancelled keeps the file that was there. An exporter must fail, never leave something out in silence: a table that doesn't exist anymore (`_missingTable()`), a SQL Server module without a readable text (a comment in the dump and a warning in the copy, `_modules()`; the same for its sequences, synonyms and types and for the functions, packages, DDL triggers and external procedures of Firebird, `_skippedObjects()`), rows hidden by a policy (`row_security = off`; `_checkHiddenRows()` in SQL Server, where they are hidden to administrators too), a lost connection (the rows of a driver stream are read through `whileConnected()`, or it would wait forever), a text that is not UTF-8 (its bytes are written). Text in a comment goes through `buildComment()`: a name can have line breaks. PostgreSQL dumps enable row-level security with the table and write its policies at the end (`_addPolicies()`), so one that fails never leaves the rows open. SQL Server dumps write the security policies of their tables at the end too (`securityPolicies.ts`), in the schema of the dump; a copy that couldn't create one is refused before it starts (`checkPolicies()`), and replacing a table takes away only its own predicates (`dropSecuredTable()`). Test: `exportSafety.spec.ts`, for every engine.
- **Compressed SQL files**: dumps are written as `sql`, `sql.gz` or `sql.zip` (`BaseExporter._createOutput()`). Reading goes only through `importers/scriptFile.ts`: the format comes from the first bytes, never from the extension (the `.sql.zip` of old versions are gzip), and nothing is extracted to disk. With more SQL files in an archive the user chooses one (`entry`). Export window flags: `exportSchemaCreation`, `exportTargetSchema`.
- **Copy to another connection** (`copy-schema`, customization `copyTo` = engines that run its script as it is, for the others see the next point; export window, *Destination: Connection*): the script of an export goes straight into the importer, with the `copy` options of both. Rules: nothing is written over an object the user didn't accept by name (`conflicts`), the first error stops it, and only what the copy itself created is removed. PostgreSQL and SQLite do it with one transaction; elsewhere `ScriptImporter` tracks the created objects, so an exporter must write each `CREATE` as a statement (a `GO` batch in SQL Server) of its own. What can't be copied is never silent: `copy.onWarning()` with a `TaskWarning` code (text in `warningText()`). Errors never contain values of the rows. Test: `copySchema.spec.ts`.
- **Copy to another engine** (`preview-copy`, then `copy-schema`; [ARCHITECTURE.md](ARCHITECTURE.md) → *Export and import*): only tables. The rules of an engine are its `conversion` customization, the logic is in `common/libs/conversion/` (pure, also run by the window): no pair of engines has code of its own. Everything that is not the same gives a `Difference` (a new code needs its text in `database.differences` and a line in `differences.spec.ts`); a value that can't be kept is told in the preview or stops the copy, never changed in silence. Rows are read as text and stay text up to the `valueWriter`: no JS numbers or dates. The types the user can choose are the data types of the destination, less the ones that can't take the copied values (`typeChoice.ts`). Test: `dataCopy.spec.ts`, every engine to every other (`ANTARES_TEST_COPY_SOURCE=<engine>` for one source).
- **SQL file for another engine** (`export` with `convertTo`, *Target database* in the export window; `ConvertedExporter.ts`): the same conversion, written by the `SchemaWriter` of the destination with `isScript`. That writer comes from `engines/<engine>/script.ts` through `loadScriptEngine()`: no connection and no driver, so a `SchemaWriter` must never import one (`startupModules.spec.ts`). The file is for the minimum supported version (`minSupportedVersion`), its names are not qualified (except in SQL Server), its comments are `--`, and it must run in the official client of the engine too, not only in the importer. A failed export leaves no file. SQL of the scripts: `scripts.spec.ts` (snapshots).
- **Copy to a new database file** (`copy-schema` with `newFile`, *New SQLite file* and *New DuckDB file* among the connections; `newDatabaseFile.ts`): offered for the engines with `newDatabaseFile`. The file is created when the copy starts, never at the choice or by the preview (`preview-copy` with `targetClient`), and removed unless the copy completed; one that is there is never touched. There is no connection until the user saves it: the task has `targetFile`. From the same engine the schema keeps its name, otherwise it's the one of an empty database. A DuckDB database has the name of its file: it can't be the one of the schema, or every `schema.table` is ambiguous. Test: `copyNewFile.spec.ts`.
- **Comparison of two schemas** (`compare-schemas`, flag `schemaCompare`, tab `schema-diff`): it only reads (its script is in the next point), and only between connections of the same engine (MySQL and MariaDB are the same). The handler answers the two snapshots and the window compares them (`WorkspaceTabSchemaDiff*.vue`, `libs/schemaComparison.ts`): other options, or source and destination swapped, need no other reading. The tab saves what is compared, never the result. Every code (risk, reason, notice, type) has its text in `database.comparison`. `useConnectionOpener.ts` opens the other connections, and closes only what it opened: here with `isHidden`, connections with a uid of their own (`sessionUid()`) that the window doesn't show, the workspace opens only when the user goes there (`openWorkspace()`: generated script, a table). A workspace opened by the app and not by the user is connected with `isAutomatic`, or it would become the last connection used, and the selected one. `<Engine>SnapshotReader` reads a whole schema with a few queries, never one for each table, and leaves the texts as the server writes them; `common/libs/schemaDiff/` (pure) makes them comparable (`normalize.ts`), pairs them and gives every difference a risk (`compareSchemas.ts`, `typeRisk.ts`). What is not known to be the same stays a difference: hiding one is worse than a false alarm. What a reader leaves out must be in its `notices`. In PostgreSQL it reads with an empty `search_path`, or a view on the table of another schema would look like one on its own. A new property of tables or columns goes in the reader, in `compareSchemas.ts` with its risk, and in the scenarios of `compareSchemas.spec.ts` (a copied schema has no differences); `compareSamples.spec.ts` does it with the samples and a thousand tables.
- **Migration script** (`write-migration`, flag `schemaMigration`, every engine): makes the destination of a comparison equal to the source, for the differences chosen in the tab. The app never runs it: it goes in a query tab of the destination, in the clipboard or in a file. What can be chosen, what each difference needs and the names that changed are in `common/libs/schemaDiff/` (`migrationItems.ts`, `renames.ts`; pure, also run by the window through `libs/schemaMigration.ts` and `useSchemaMigration.ts`); `writeMigration.ts` reads the destination again and answers `changed` instead of the script if an object of it is not the compared one anymore. `core/MigrationWriter.ts` decides the order of the statements and what has to step aside (indexes, checks, foreign keys, computed columns, views on something that changes: dropped and written again as they were), from the texts of the snapshots; the SQL is in `<Engine>MigrationWriter.ts`, returned by `script.ts`: no connection, no driver. Rules: what the comparison ignores or the user leaves out stays as it is; nothing that deletes data is selected at first; what no statement can do is an `obstacle`, never skipped in silence; the scripts are a transaction, also in the official clients (`psql`, `sqlcmd`, SSMS, `sqlite3`), but in MySQL and Firebird each statement is final and the script says it. Where ALTER TABLE does little the table is created again with its rows (`_isRebuilt()`): in SQLite one at a time, with a count of the rows and of the orphans before and after; in DuckDB with all the tables that refer to it, and `common/libs/schemaDiff/rebuiltTables.ts` says which ones both to the writer and to the window (a table that refers to itself can't be: an obstacle). In Firebird the values of a column whose type can't be altered (`firebirdTypes.ts`) go in a new one. After an error in a script the connection must not stay in its transaction: `scriptErrors.spec.ts`. Every change of a writer needs a case in `migrationCases.ts`: `migrateSchemas.spec.ts` runs the script as a query tab does, then there must be no differences and the rows must still be there. `migrateSamples.spec.ts` does it with the samples; SQL snapshots in `migrationScripts.spec.ts`.
- **Check of the rows** (`check-rows`, *Check the data* in the comparison tab): counts the rows of the destination that would stop a script, or that would lose something, for every risky difference. It only reads and answers numbers, never values, not even in an error. `schemaDiff/checkRows.ts` runs the queries, one reading for all the conditions on the same table and never in a transaction; their SQL is in `core/RowCheckWriter.ts` and `<Engine>RowCheckWriter.ts` (from `script.ts`: no driver). They look at the rows as they will be: columns with their new name, new ones with their constant default. What can't be known before the change is `null`, never 0. What an engine accepts anyway goes in `_tolerated`. A new `DiffRiskReason` about the rows goes in `_count()` with its text in `database.comparison.counted`. `checkRows.spec.ts` compares the counts with what the script does: it fails where there are some, and only there.
- **SQL snapshots** ([`__snapshots__`](tests/unit/clients/__snapshots__)) pin each client's SQL. Changes must be intentional: `npm run test:unit -- -u`, justified in the PR.
- **Themes**: validated JSON (`common/themes/theme.ts`: metadata, `appearance` dark/light, UI color and shape tokens, editor colors + syntax, folder palette `accent`). Built-in `dark`/`light` tokens in `src/renderer/scss/themes/*.scss`; imported themes stored in `themes.json` (electron-store) and applied by `stores/themes.ts` as CSS variables on `#wrapper`, over the built-in of the same appearance. Active id: setting `application_theme`. Gallery: antares-sql/themes.
- **Result charts** (ECharts, query tabs): never wrap the ECharts instance in a Vue `ref` (as for `EditorView`); register new chart types or components in `libs/charts/echarts.ts`; series colors come from the theme tokens `chart-series-1…8` (fixed order, validated palette). Chart config = column names only: AI agents set it with `set_chart` and never see values.
- **Code editors** (CodeMirror 6): `QueryEditor.vue` (SQL, schema-aware completion) and `BaseTextEditor.vue` share `src/renderer/libs/editor/` (setup, themes, keymap, search widget, `sql/` dialects + completion). Never wrap an `EditorView` in a Vue `ref`. Editor colors are theme data (`EditorThemeDefinition` in `common/themes/editorTheme.ts`), no separate setting. `changedLines.ts` marks the lines that differ from the saved text (`original` prop of `QueryEditor`: the file of a query tab, the routine in the database). Key bindings go through `yieldingToAppShortcuts()` (Electron runs a menu accelerator only if the page didn't handle the key).
- **CI**: [test.yml](.github/workflows/test.yml) runs on PRs and `develop`, and gates beta/stable releases. Integration tests (docker DBs, heavy) skip pushes to `develop`: they run on PRs, releases and manual dispatch.

## Conventions

- 3-space indent, single quotes, semicolons, `simple-import-sort`: run `npm run lint:fix`.
- IPC events kebab-case; Vue files PascalCase with `Base`/`The`/coupled-name prefixes.
- Conventional Commits (commitlint: `feat|fix|docs|chore|style|refactor|build|ci|test|revert|perf`, subject not upper/Pascal/Start case). Scopes: `UI, core, MySQL, PostgreSQL, SQLite, Firebird SQL, SQL Server, DuckDB, Windows, Linux, MacOS, translation, deps, Flatpak`.
- Work on `develop`; `master` is the release branch. Releases via `standard-version` (`npm run release` / `release:beta`).
- New UI strings go in `src/renderer/i18n/en-US.ts` first; other locales fall back to English.
- **After a change users can see** in the renderer, run the UX check ([.claude/skills/ux-check](.claude/skills/ux-check/SKILL.md)) in the real app before calling it done: usability and simplicity are what Antares is chosen for.

## Accessibility

Everything must work with the keyboard alone and be named for screen readers, **without changing anything for mouse users**: no focus rings after a click (focus styles come only from the modality-gated rule in `main.scss`), no focus moves after a click (check `isKeyboardModality()`). How-to: [DESIGN.md](DESIGN.md) → *Accessible components*. Building blocks:

- Prefer native `<button>`. A clickable `<div>`/`<li>`/`<a>` without `href`/`BaseIcon` gets `v-button` (role, tab stop, Enter/Space; its value names icon-only elements: `v-button="t('general.close')"`). Inside composite widgets keep explicit `role`/`tabindex` (e.g. `role="menuitem" tabindex="-1"`).
- Spectre tab bars (`ul.tab` > `li.tab-item.active`): `v-tablist`. The workspace tab bar has its own roving tabindex in `Workspace.vue`.
- Modals: bind `trapRef` from `useFocusTrap()` to `.modal-container` (dialog role, title, focus trap/restore).
- `BaseContextMenu` (`.context-element`, `.context-submenu`) and Spectre dropdowns (`.dropdown` > `.dropdown-toggle` + `.menu`, `libs/a11y/dropdowns.ts`) get keyboard navigation automatically.
- Trees: `useTreeNavigation` (`<details>/<summary>` folders + `[data-tree-item]` leaves with `tabindex="-1"`).
- Form controls are labelled by their `.form-group`'s `.form-label` (`libs/a11y/formLabels.ts`); otherwise give `aria-label`.
- Switches and checkboxes: `@click.prevent` on the `label.form-switch` / `label.form-checkbox` + `:checked` on the input (no focus after a click); Space and screen readers are handled by `libs/a11y/checkboxes.ts`.
- F6/Shift+F6 cycle main areas (`libs/a11y/regions.ts`): update its list when the layout changes.
- Never `outline: none` on focusable elements without an alternative. Reduced motion (system or *Reduce motion* setting) is resolved into `<html data-reduced-motion>` (`libs/reducedMotion.ts`): check that attribute (CSS) or `isReducedMotion()` (JS), never `@media (prefers-reduced-motion)`.
- **RTL** (Arabic, Hebrew): `App.vue` sets `dir`/`lang` from `localeDirection()` (`i18n/supported-locales.ts`). Write physical `left`/`right` CSS: `postcss-rtlcss` (override mode) adds `:where([dir="rtl"])` overrides at build time, LTR output unchanged. Exclude with `/*! rtl:ignore */` or `/*! rtl:begin:ignore */ … /*! rtl:end:ignore */` (the `!` survives Sass in production), as in `scss/_rtl.scss`. JS-computed positions (context menus, select lists, dropdowns) and arrow-key handlers check `document.documentElement.dir === 'rtl'`.
