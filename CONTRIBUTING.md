# Contributors Guide

This guide gives you what you need to start contributing to Antares SQL: how the app is organized, how to run and test it, and the conventions we follow.
For a deeper tour of the architecture read [ARCHITECTURE.md](ARCHITECTURE.md); for the full list of commands and known gotchas read [AGENTS.md](AGENTS.md); for UI and accessibility guidelines read [DESIGN.md](DESIGN.md).
For any other question, open a [discussion](https://github.com/antares-sql/antares/discussions) or [contact me](https://github.com/Fabio286).

## Tech stack

| Area | Tech |
|---|---|
| Shell | [Electron](https://www.electronjs.org/) |
| UI | [Vue 3](https://vuejs.org/) (`<script setup lang="ts">`), [Pinia](https://pinia.vuejs.org/), [vue-i18n](https://vue-i18n.intlify.dev/), [Spectre.css](https://picturepan2.github.io/spectre/) (vendored) + SCSS, [CodeMirror 6](https://codemirror.net/) |
| Language | TypeScript |
| Bundling | webpack 5, with three configs: main, renderer and workers |
| Persistence | [electron-store](https://github.com/sindresorhus/electron-store) (settings, connections, tabs, history, ...; credentials are encrypted) |
| DB drivers | `mysql2`, `pg`, `better-sqlite3`, `node-firebird`, `mssql`, SSH tunnels via `ssh2` |
| Packaging | [electron-builder](https://www.electron.build/) |
| Tests | [Vitest](https://vitest.dev/) (unit and integration), [Playwright](https://playwright.dev/) (e2e and packaged app) |

## Getting started

Requirements: **Node.js 22.15+** (see `.nvmrc`) and, for integration tests, **Docker**.

```console
git clone https://github.com/antares-sql/antares.git
cd antares
git checkout develop
npm install
npm run debug
```

`npm run debug` starts the webpack dev server and opens Antares with the debugger enabled. No native rebuild is needed after `npm install`.

## How the app is organized

Antares runs code in three kinds of JavaScript contexts:

- **Main process** (`src/main/`): owns every database connection, the native menu and shortcuts, file dialogs and the auto-updater. It knows nothing about the UI.
- **Renderer process** (`src/renderer/`): a single Vue app. It never talks to a database directly: everything goes through IPC.
- **Worker threads** (`src/main/workers/`): SQL dumps and imports, which can run for minutes and must not block the main process. Each worker opens its own connection.

Code shared by all of them lives in `src/common/`.

```text
src/
  main/
    main.ts            window creation and app lifecycle
    ipc-handlers/      one module per domain (tables, schema, views, routines, ...)
    libs/
      clients/         one client class per engine (being split into db/)
      db/              EngineRegistry, core (QueryBuilder, dialects, contracts) and engines/<engine>/
      exporters/ importers/
    workers/           exporter / importer entry points
  renderer/
    components/        Vue components
    stores/            Pinia stores (workspaces is the core one)
    ipc-api/           typed wrappers around ipcRenderer.invoke, one per handler module
    composables/ libs/ scss/ i18n/
  common/
    interfaces/        shared types
    customizations/    per-engine feature flags
    data-types/        per-engine column type catalogs
```

### How a feature flows

1. A **component** calls a static method of an `ipc-api` class, e.g. `Tables.getTableColumns(params)`.
2. The `ipc-api` method calls `ipcRenderer.invoke('<kebab-case-channel>', params)`.
3. The **handler** in `src/main/ipc-handlers/` picks the open connection by `uid` and calls one method on its client. Handlers always answer with an envelope `{ status: 'success' | 'error', response }`.
4. The **engine client** builds and runs the SQL.
5. Back in the renderer, the caller checks `status` and shows `response` in a notification on error.

### Database engines

Each engine has a client class and a set of pieces under `src/main/libs/db/engines/<engine>/`:

- `<Engine>Dialect`: identifier quoting and literals.
- `<Engine>Ddl`: pure builders for `CREATE` / `ALTER` / `DROP` statements.
- `<Engine>Connections`: pool or single connection, query tab transactions, keepalive.
- `<Engine>Parsers`: pure parsers of server metadata.

`EngineRegistry.ts` is the only place that knows which engines exist. The client API is defined in `db/core/contracts.ts`: `DatabaseClient` lists what every engine has, while optional features (routines, schedulers, users, ...) are **capabilities** that an engine declares with `implements`.

Clients are being moved piece by piece from the monolithic `clients/*Client.ts` into `db/engines/`: new code should go into the engine pieces.

### Engine differences in the UI

**Everything above the client class must be client-agnostic.** The renderer never checks which engine it is talking to (`client === 'pg'`). Instead, each engine has a `Customizations` object in `src/common/customizations/`, merged over `defaults.ts`, with feature flags and values such as the SQL dialect for the editor. Components read them from the current workspace:

```vue
<template>
   <div v-if="workspace.customizations.triggers">
      <!-- triggers UI -->
   </div>
</template>
```

Customizations are also the way to ship **a feature that is ready for one engine but not for others**. A unit test checks that every flag turned on has the matching client capability.

### State

Pinia stores in `src/renderer/stores/` hold the app state. `workspaces` is the hub: one workspace per connection, with its status, database structure and open tabs. Components read a workspace with `getWorkspace(uid)` and change it only through store actions. Other stores handle connections, settings, themes, history, scratchpad and notifications.

Workspaces and tabs **stay mounted** when you switch between them: remove global listeners in `onBeforeUnmount` and check `isSelected` before reacting to global shortcuts.

## Common tasks

- **Adding a feature** usually touches: engine client → IPC handler → `ipc-api` → store or component → customizations flag → i18n strings.
- **Adding an engine**: client class and engine pieces under `db/engines/<engine>/` → `index.ts` (exports `engine`) → register it in `EngineRegistry.ts` → customizations and data types in `common/` → record introspection fixtures.
- **Adding UI text**: add the key to `src/renderer/i18n/en-US.ts` first; other languages fall back to English. See [Translate Antares](https://github.com/antares-sql/antares/wiki/Translate-Antares) to add or update a translation.

## Tests

Tests run inside Electron's Node runtime, so always use the npm scripts instead of calling `vitest` directly.

```console
npm test                     # unit tests, no database needed
npm run test:db:up           # start the test databases with Docker or Podman, with sample databases (sakila, pagila, ...)
npm run test:db:samples      # reset the sample databases
npm run test:integration     # integration tests against the test databases
npm run test:db:down         # stop and remove the test databases
npm run test:e2e             # Playwright against the compiled app
```

- **SQL snapshots** in `tests/unit/clients/__snapshots__` pin the SQL generated by each client. If you change one on purpose, update it with `npm run test:unit -- -u` and explain why in the pull request.
- After changing an introspection query, re-record the fixtures with `npm run test:fixtures:record` (test databases must be running).
- In development, *Settings → Data → Apply debug data* creates ready-made connections to the Docker test databases, with sample notes and saved queries with charts.

### Docker or Podman

The scripts that need containers use `docker compose` or `podman compose`, whichever works (Docker first). Set `ANTARES_CONTAINER_ENGINE=podman` (or `docker`) to choose one.

Podman needs two things:

- [Docker Compose](https://github.com/docker/compose/releases) as its compose provider, e.g. the binary saved as `~/.docker/cli-plugins/docker-compose` and made executable.
- Its API socket: `systemctl --user enable --now podman.socket`.

In the terminal of VS Code installed as a Flatpak, the scripts use the Docker or Podman of the host.

The SQLite and DuckDB samples need no container: `npm run test:db:samples -- sqlite duckdb`.

## Build

```console
npm run compile              # production webpack build into dist/
npm run build                # compile + electron-builder (output in build/)
npm run build:linux:docker   # Linux build (deb + AppImage) inside a container, from any OS
```

## Conventions

### Code style

- 3 spaces indentation, single quotes, semicolons, sorted imports.
- Use **template literals** to compose strings and **avoid unnecessary dependencies**.

The project includes [ESLint](https://eslint.org/) and [Stylelint](https://stylelint.io/) configs; enabling lint on save in your editor is recommended. Lint also runs automatically on pre-commit.

```console
npm run lint                 # check the style rules
npm run lint:fix             # fix what can be fixed automatically
npm run typecheck            # type check (.ts and .vue)
```

### Electron

- **kebab-case** for IPC channel names.

### Vue

- **PascalCase** file names (`.vue`) and component tags (`<MyComponent/>`).
- `Base` prefix for generic building blocks, `The` prefix for single-instance components, `Modal` prefix for dialogs, `Workspace` prefix for per-connection UI.
- [Tightly coupled component names](https://vuejs.org/style-guide/rules-strongly-recommended.html#tightly-coupled-component-names) and [order of words in component names](https://vuejs.org/style-guide/rules-strongly-recommended.html#order-of-words-in-component-names).
- **kebab-case** in templates for props and event names.

### Accessibility

Every feature must work with the keyboard alone and have a name for screen readers, without changing anything for mouse users. Prefer native `<button>` elements, or add the `v-button` directive to clickable elements that aren't buttons. The available building blocks (focus trap for modals, tab lists, trees, context menus, RTL support) are described in [AGENTS.md](AGENTS.md#accessibility) and [DESIGN.md](DESIGN.md).

### Branches and pull requests

- Work on a branch created from **`develop`** and open pull requests against `develop`. `master` is the release branch.
- CI runs the tests on every pull request.

### Commits

The project follows [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), enforced by commitlint.
Keep **single scoped commits with a type prefix** (`feat`, `fix`, `docs`, `chore`, `style`, `refactor`, `build`, `ci`, `test`, `revert`, `perf`), because releases and the [CHANGELOG.md](https://github.com/antares-sql/antares/blob/master/CHANGELOG.md) are generated from them with [standard-version](https://github.com/conventional-changelog/standard-version).
Common scopes: `UI`, `core`, `MySQL`, `PostgreSQL`, `SQLite`, `Firebird SQL`, `SQL Server`, `DuckDB`, `Windows`, `Linux`, `MacOS`, `translation`, `deps`, `Flatpak`.

```text
feat(PostgreSQL): support materialized views refresh
fix(UI): keep the selected tab after reconnecting
```

Visual Studio Code users may find the [Conventional Commits](https://marketplace.visualstudio.com/items?itemName=vivaxy.vscode-conventional-commits) extension useful: the project settings already list the scopes.

## Debug

```console
npm run debug
```

Antares then listens on port **9222** for the main process and **9223** for the renderer.
In **Visual Studio Code**, launch the **Electron: All** configuration to attach to both (or *Electron: Main* / *Electron: Renderer* separately).
