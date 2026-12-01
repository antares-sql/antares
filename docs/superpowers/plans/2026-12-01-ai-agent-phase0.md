# AI Agents (ACP + MCP) — Phase 0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Headless prototype of the AI agent integration: Antares spawns an ACP agent, gives it a structure-only MCP server bound to one workspace connection, denies the agent's native tools, and is proven end-to-end by a scripted fake agent in CI.

**Architecture:** Everything lives in the main process under `src/main/libs/ai/`. `acp/` is the only code that knows the Agent Client Protocol (spawn, `initialize`, `session/new`, `session/prompt`, `session/cancel`, permission requests). `mcp/` is a transport-agnostic MCP server whose tools read the structure through a narrow `StructureReader` (adapter over `DatabaseClient`), filtered by the connection's AI policy; it is exposed to the agent over Streamable HTTP on `127.0.0.1` with a per-session bearer token. A session manager keyed by workspace uid is driven over IPC; the renderer gets only a thin ipc-api (the chat UI is Phase 1).

**Tech Stack:** `@agentclientprotocol/sdk` (ACP v1 stable entry point), `@modelcontextprotocol/sdk` + `zod`, Node `child_process`/`http`, Vitest (run inside Electron), docker test DBs for the structure reader.

**Spec:** `docs/superpowers/specs/2026-12-01-ai-agent-design.md` (Italian). Section numbers below (§n) refer to it.

## Roadmap (one plan per phase)

The spec covers several subsystems; each phase gets its own plan, written when the previous one is merged, so it can build on real interfaces.

| Phase (§16) | Plan | Content |
| --- | --- | --- |
| 0 | **this plan** | SDKs, policy types, structure reader, MCP server (structure tools), HTTP transport, agent process, ACP session, session manager + IPC, fake agent e2e |
| 1 — MVP | `…-ai-agent-phase1.md` | Settings (global on/off, agent list + custom agent, PATH fallback), chat sidebar (streaming markdown, thoughts, tool cards, plan, stop), context chips + content blocks (§8), AI tabs + `open_query_tab`/`write_to_tab`/`suggest_edit`/`propose_change`/`get_tab_result` (§9), statement summary before Run (§10.3), stdio bridge if the MVP agent lacks HTTP MCP, a11y + i18n |
| 2 | `…-phase2.md` | Dedicated read-only agent connection per engine (§10.1, §11), `run_query`/`explain_query`, server-side timeouts, row streaming + truncation, cancel → DB kill, "AI" tab in the connection modal + presets (§7) |
| 3 | `…-phase3.md` | Per-table permissions from the plan (§7.3), previews, Commit/Rollback, AI-labelled history (§10.5), chat history storage (§14) |
| 4 | `…-phase4.md` | User docs (incl. local model page §13), full i18n, exit criteria |

Phase 0 decisions that close or narrow open items of §17:

- **MCP transport:** Phase 0 implements HTTP on localhost + token (§6.1 option A). The server is transport-agnostic (`McpServer` instance per session), so the stdio bridge (option B) can be added in Phase 1 without touching tools. If the agent's `initialize` does not declare `mcpCapabilities.http`, session start fails with `AiError('mcp-http-unsupported')`.
- **Connection used for structure tools:** Phase 0 reuses the workspace's existing client (introspection only, no agent-written SQL reaches the DB). The dedicated read-only connection (§10.1) arrives with `run_query` in Phase 2.
- **Feature gate:** Phase 0 handlers are registered only when `process.env.ANTARES_AI === '1'`. No setting, no UI.

## Global Constraints

- No agent process and no network listener exist until the first `ai-prompt` of a workspace (§3.2, §5.2 "avvio pigro").
- The client never declares filesystem or terminal capabilities in `initialize` (§5.3).
- Permission requests for any tool that is not an Antares MCP tool are rejected automatically (§5.5).
- No credential (password, SSH data, connection string, cert paths) ever appears in MCP tool output or in agent env/args (§6.3, §14).
- Default policy for a connection without `ai` settings is `off`: every tool answers with a refusal (§7.2).
- Excluded tables are invisible everywhere, including structure and search; an excluded table answers exactly like a missing one (§7.1).
- Refusals are readable and actionable English messages returned as MCP tool errors (`isError: true`), never thrown transport errors (§6.3).
- ACP protocol code is imported only from `src/main/libs/ai/acp/` and only from the SDK's root (v1 stable) entry, never `./unstable` or `./experimental/*` (§4).
- Agent processes are killed (whole process tree) on session stop and on app quit (§5.2).
- Code style: 3 spaces, single quotes, semicolons (`npm run lint:fix`). Commits: Conventional Commits, scope `core`, **no co-author trailer**.

## Review Focus

- **Windows `.cmd` shims and orphans:** an npm-installed agent (`opencode.cmd`) launched with `shell: true` runs under `cmd.exe`; killing the shell PID alone leaves the agent alive. Stop must kill the tree (Task 7 test `kills the whole tree`).
- **Exclusion matching:** policy says `public.Users`, DB has `users` (MySQL on Windows, SQL Server CI collation) or vice versa. Expected: excluded regardless of case — hiding too much is the safe side (Task 2 test `matches case-insensitively`).
- **Stale or foreign MCP calls:** a request to the MCP port without the token, with the token of a stopped session, or with a non-loopback `Host` header (DNS rebinding from a browser page). Expected: 401/403, no tool runs (Task 5 tests).
- **Agent writes garbage on stdout** (npm update notices, a banner): the session must end with a clear `AiError('agent-protocol')`, process killed, no unhandled rejection in main (Task 10 script `garbage-stdout`).
- **Huge schemas:** `search_tables` on a schema with 5 000 tables must page (`limit` capped at 200) and `describe_table` must not return unbounded DDL (DDL truncated at 20 000 chars with a note) (Task 4 tests).

---

### Task 1: Dependencies and module loading

**Files:**
- Modify: `package.json` (dependencies), `tsconfig.json` (`paths`)
- Test: `tests/unit/ai/sdkLoading.spec.ts`

**Interfaces:**
- Produces: importable `@agentclientprotocol/sdk` (`ClientSideConnection`, `AgentSideConnection`, `ndJsonStream`, `PROTOCOL_VERSION`, types), `@modelcontextprotocol/sdk/server/mcp.js` (`McpServer`), `@modelcontextprotocol/sdk/server/streamableHttp.js`, `@modelcontextprotocol/sdk/client/index.js`, `@modelcontextprotocol/sdk/inMemory.js`, `zod`.

- [ ] **Step 1:** `npm install @agentclientprotocol/sdk@~2.12.0 @modelcontextprotocol/sdk@~1.32.2 zod@^4` (exact `~` ranges like the rest of `package.json`). Both stay webpack externals (all dependencies are); the ACP SDK is ESM-only and is loaded by `require()` (Node 24, see AGENTS.md).
- [ ] **Step 2:** In `tsconfig.json` `paths`, next to `conf`, map the types TypeScript (`moduleResolution: node10`) cannot find through `exports`:
  ```jsonc
  // ESM-only / exports-only packages: types reachable only through "exports"
  "@agentclientprotocol/sdk": ["./node_modules/@agentclientprotocol/sdk/dist/v1/stable/acp.d.ts"],
  "@modelcontextprotocol/sdk/*": ["./node_modules/@modelcontextprotocol/sdk/dist/esm/*"]
  ```
- [ ] **Step 3: Write the test** `sdk modules load` — imports the five entry points above and asserts `typeof ClientSideConnection === 'function'`, `typeof McpServer === 'function'`, `typeof StreamableHTTPServerTransport === 'function'`, `typeof InMemoryTransport.createLinkedPair === 'function'`, `PROTOCOL_VERSION === 1`.
- [ ] **Step 4:** `npm test -- tests/unit/ai/sdkLoading.spec.ts` → PASS; `npx tsc --noEmit -p .` → no new errors; `npm run compile` → succeeds.
- [ ] **Step 5:** Commit `build(core): add ACP and MCP SDKs`.

### Task 2: AI types and connection policy

**Files:**
- Create: `src/common/interfaces/ai.ts`, `src/common/libs/aiPolicy.ts`
- Modify: `src/common/interfaces/antares.ts` (`ConnectionParams.ai?: AiConnectionPolicy`)
- Test: `tests/unit/common/aiPolicy.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  // src/common/interfaces/ai.ts
  export type AiPreset = 'off' | 'development' | 'sensitive' | 'custom';
  export type AiDataAccess = 'allowed' | 'perTable' | 'structureOnly';
  export interface AiConnectionPolicy {
     preset: AiPreset;
     dataAccess: AiDataAccess;
     excludedTables: string[];      // 'schema.table'; 'table' alone = every schema
     timeoutMs: number;
     maxRows: number;
     planCostThreshold: number | null;
     confirmRun: 'destructive' | 'always';
  }
  export interface AiAgentConfig { id: string; name: string; command: string; args: string[]; env: Record<string, string> }
  export type AiErrorCode = 'agent-not-found' | 'agent-start-timeout' | 'agent-init-timeout' | 'agent-exited'
     | 'agent-protocol' | 'agent-auth-required' | 'mcp-http-unsupported' | 'ai-disabled';
  export interface AiSessionEvent { workspaceUid: string; kind: 'update' | 'error' | 'ended'; update?: unknown; error?: { code: AiErrorCode; message: string } }
  ```
  ```ts
  // src/common/libs/aiPolicy.ts
  export const AI_PRESETS: Record<Exclude<AiPreset, 'custom'>, AiConnectionPolicy>;
  export function resolveAiPolicy (policy?: Partial<AiConnectionPolicy>): AiConnectionPolicy;
  export function isTableExcluded (policy: AiConnectionPolicy, schema: string, table: string): boolean;
  export const isAiEnabled = (policy: AiConnectionPolicy) => policy.preset !== 'off';
  ```
  `AiError` (class, `code: AiErrorCode`) lives in `src/main/libs/ai/AiError.ts` and is created in Task 7.

Preset values (§7.2; numbers are Phase 0 defaults, revisited in Phase 2 per §17): `off` → `dataAccess: 'structureOnly'`, `excludedTables: []`, `timeoutMs: 0`, `maxRows: 0`, `planCostThreshold: null`, `confirmRun: 'always'`; `development` → `allowed`, `60000`, `1000`, `null`, `destructive`; `sensitive` → `perTable`, `5000`, `200`, `null`, `always`. `resolveAiPolicy(undefined)` → `off`; a partial policy is merged over its preset (`custom` merges over `sensitive`).

- [ ] **Step 1: Write the failing tests:** `defaults to off` (`resolveAiPolicy(undefined).preset === 'off'`, `isAiEnabled` false); `custom merges over sensitive` (`resolveAiPolicy({ preset: 'custom', maxRows: 50 })` → `maxRows 50`, `timeoutMs 5000`); `schema-qualified exclusion` (`['shop.users']`: `shop/users` true, `crm/users` false); `bare exclusion matches every schema` (`['users']`: `crm/users` true); `matches case-insensitively` (`['public.Users']`: `PUBLIC/users` true).
- [ ] **Step 2:** `npm test -- tests/unit/common/aiPolicy.spec.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement the two files and add `ai?: AiConnectionPolicy` to `ConnectionParams`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(core): add AI connection policy types`.

### Task 3: Structure reader

**Files:**
- Create: `src/main/libs/ai/mcp/structureReader.ts`
- Test: `tests/integration/aiStructureReader.spec.ts`, `tests/unit/ai/filteredReader.spec.ts`

**Interfaces:**
- Consumes: `DatabaseClient` (`getStructure`, `getTableColumns`, `getTableIndexes`, `getKeyUsage`, `requireCapability/hasCapability(client, 'tableDdl')`), Task 2 `isTableExcluded`.
- Produces:
  ```ts
  export interface AiTableSummary { schema: string; name: string; type: 'table' | 'view'; comment: string }
  export interface AiColumn { name: string; type: string; nullable: boolean; default: string | null; key: string; comment: string }
  export interface AiIndex { name: string; type: string; columns: string[] }
  export interface AiForeignKey { name: string; columns: string[]; refSchema: string; refTable: string; refColumns: string[] }
  export interface AiTableDescription extends AiTableSummary { columns: AiColumn[]; indexes: AiIndex[]; foreignKeys: AiForeignKey[]; ddl: string | null }
  export interface StructureReader {
     engine (): { client: antares.ClientCode; version: string };
     listSchemas (): Promise<string[]>;
     listTables (schema: string): Promise<AiTableSummary[]>;
     describeTable (schema: string, table: string): Promise<AiTableDescription | null>;   // null = not found
  }
  export function clientStructureReader (client: DatabaseClient): StructureReader;
  export function filteredReader (reader: StructureReader, policy: AiConnectionPolicy): StructureReader;
  ```
  `clientStructureReader` caches `getStructure` per schema for the reader's lifetime (one session); `describeTable` returns `null` when the table is not in `listTables(schema)`. `ddl` is `null` when the engine lacks `tableDdl`. `filteredReader` drops excluded tables from `listTables`, returns `null` from `describeTable` for them, and removes foreign keys pointing to excluded tables.

- [ ] **Step 1: Write the failing unit tests** (`filteredReader` over an in-memory fake reader): `hides excluded tables from list`, `describe of excluded table is null`, `drops foreign keys to excluded tables` (orders → users FK gone when `users` excluded).
- [ ] **Step 2: Write the integration test**, one `describe` per engine from `ANTARES_TEST_ENGINES` (same helpers as `tests/integration/clients.spec.ts`): create `ai_parent(id pk)` and `ai_child(id pk, parent_id fk → ai_parent, comment on the table where the engine supports it)`, then assert `listSchemas()` contains the test schema, `listTables` contains both with `type 'table'`, `describeTable(schema, 'ai_child')` has 2 columns, a primary index on `id`, one FK with `refTable 'ai_parent'`, and `describeTable(schema, 'nope')` is `null`.
- [ ] **Step 3:** `npm test -- tests/unit/ai/filteredReader.spec.ts` → FAIL; `npm run test:integration -- tests/integration/aiStructureReader.spec.ts` (with `npm run test:db:up`) → FAIL.
- [ ] **Step 4:** Implement. Map each engine's `getTableColumns`/`getTableIndexes`/`getKeyUsage` rows to the `Ai*` shapes in one place; if an engine returns a different shape, normalise there (never branch on `_client` outside this file).
- [ ] **Step 5:** Both commands → PASS on all engines (`ANTARES_TEST_ENGINES` unset).
- [ ] **Step 6:** Commit `feat(core): add structure reader for AI tools`.

### Task 4: Antares MCP server with structure tools

**Files:**
- Create: `src/main/libs/ai/mcp/antaresMcpServer.ts`, `src/main/libs/ai/mcp/structureTools.ts`, `src/main/libs/ai/mcp/instructions.ts`
- Test: `tests/unit/ai/mcpStructureTools.spec.ts`

**Interfaces:**
- Consumes: Task 3 `StructureReader`, `filteredReader`; Task 2 `AiConnectionPolicy`, `isAiEnabled`.
- Produces:
  ```ts
  export interface McpSessionContext { connectionName: string; reader: StructureReader; policy: AiConnectionPolicy; defaultSchema: string | null }
  export const ANTARES_MCP_NAME = 'antares';
  export const ANTARES_TOOL_NAMES: readonly string[];   // ['list_connections','list_schemas','search_tables','describe_table']
  export function createAntaresMcpServer (ctx: McpSessionContext): McpServer;
  ```

Tools (§6.3; all outputs are one `text` content block with pretty JSON):
- `list_connections()` → `[{ name, engine, version }]` — only the session's connection.
- `list_schemas()` → `{ schemas: string[], default: string | null }`.
- `search_tables({ query?: string, schema?: string, offset = 0, limit = 50 })` → `{ total, offset, tables: AiTableSummary[] }`; `limit` clamped to 1–200; match is case-insensitive substring on name or comment; schema defaults to `defaultSchema`, else all schemas.
- `describe_table({ schema, table })` → `AiTableDescription`; DDL longer than 20 000 chars is cut and ends with `\n-- [truncated by Antares]`.

Refusal copy (exact):
- policy off: `AI access is disabled for this connection. Ask the user to enable it in the connection's AI settings.`
- not found / excluded: `` Table `<schema>.<table>` not found. Use search_tables to list available tables. ``
- unknown schema: `` Schema `<schema>` not found. Use list_schemas. ``

`instructions.ts` exports `ANTARES_MCP_INSTRUCTIONS` (passed as `McpServer` `instructions`), the four rules of §6.2 in English, plus "Engine: use the SQL dialect of the engine reported by list_connections."

- [ ] **Step 1: Write the failing tests** with `InMemoryTransport.createLinkedPair()` + MCP `Client`, over a fake reader with 250 tables in `shop` (one named `users`, one with comment `customer orders`): `lists only the session connection without credentials` (JSON has no `password`/`host` keys); `search pages and clamps limit` (`limit: 500` → 200 tables, `total 250`); `search matches comments` (`query: 'CUSTOMER'` finds the commented table); `describe excluded table answers not found` (policy excludes `shop.users` → `isError: true`, exact not-found text); `refuses everything when policy is off` (each of the 4 tools → `isError: true`, exact off text); `truncates long DDL` (fake DDL of 50 000 chars → length ≤ 20 000 + marker); `exposes instructions` (`client.getInstructions()` contains `propose_change`).
- [ ] **Step 2:** `npm test -- tests/unit/ai/mcpStructureTools.spec.ts` → FAIL.
- [ ] **Step 3:** Implement with `McpServer.registerTool(name, { description, inputSchema: zod shape }, handler)`; wrap the reader in `filteredReader` inside `createAntaresMcpServer` so no tool can bypass exclusion.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(core): add Antares MCP server with structure tools`.

### Task 5: MCP HTTP host with session token

**Files:**
- Create: `src/main/libs/ai/mcp/mcpHttpHost.ts`
- Test: `tests/unit/ai/mcpHttpHost.spec.ts`

**Interfaces:**
- Consumes: Task 4 `createAntaresMcpServer`, `McpSessionContext`.
- Produces:
  ```ts
  export interface McpEndpoint { url: string; token: string; close (): Promise<void> }
  export function startMcpHttpHost (ctx: McpSessionContext): Promise<McpEndpoint>;
  // ACP `McpServer` entry for session/new:
  export function toAcpMcpServer (ep: McpEndpoint): { type: 'http'; name: string; url: string; headers: { name: string; value: string }[] };
  ```
  One host per session: `http.createServer` on `127.0.0.1`, port `0`, path `/mcp`, `StreamableHTTPServerTransport` (stateless mode is fine). Token: 32 random bytes hex (`crypto.randomBytes`). Checks before the transport sees the request: `Authorization: Bearer <token>` compared with `crypto.timingSafeEqual` else 401; `Host` must be `127.0.0.1:<port>` or `localhost:<port>` else 403. `close()` closes server, transport and open sockets.

- [ ] **Step 1: Write the failing tests:** `serves tools with the token` (MCP `Client` + `StreamableHTTPClientTransport` with the header → `listTools` has 4 tools); `rejects missing token` (raw `fetch` → 401); `rejects wrong token` (401); `rejects foreign Host header` (`Host: evil.example` → 403); `closed host refuses connections` (after `close()`, fetch rejects); `acp entry carries the header` (`toAcpMcpServer(ep).headers[0]` = `{ name: 'Authorization', value: 'Bearer ' + ep.token }`, `name 'antares'`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(core): serve the Antares MCP server over localhost HTTP`.

### Task 6: Scripted fake agent

**Files:**
- Create: `tests/helpers/fakeAgent.mjs`, `tests/helpers/fakeAgentScripts.ts`

**Interfaces:**
- Produces: a runnable ACP agent (`process.execPath` with `ELECTRON_RUN_AS_NODE=1`, args `[fakeAgent.mjs, <scriptName>]`) built on `AgentSideConnection` + `ndJsonStream` over stdio. Script steps (JSON, chosen by name from `fakeAgentScripts.ts` and passed through env `FAKE_AGENT_SCRIPT`):
  ```ts
  type FakeStep =
     | { say: string }                                   // agent_message_chunk
     | { mcp: string; args: object }                     // calls the Antares MCP tool via the HTTP entry from session/new; reports tool_call + tool_call_update with the result text
     | { askPermission: { title: string; kind: 'execute' | 'read' | 'edit' } }  // session/request_permission, reports the outcome as a message 'permission:<optionId|cancelled>'
     | { waitCancel: true }                              // blocks until session/cancel, then ends the turn with stopReason 'cancelled'
     | { crash: number }                                 // process.exit(code)
     | { stdoutGarbage: string }                         // writes a non-JSON line to stdout
     | { hang: 'initialize' };                           // never answers initialize
  ```
  Initialize options from env: `FAKE_AGENT_NO_HTTP=1` → `mcpCapabilities.http: false`; `FAKE_AGENT_AUTH=1` → `newSession` throws ACP `auth_required`. Named scripts: `describe`, `native-tool`, `antares-tool-permission`, `cancel`, `crash`, `garbage-stdout`, `hang-init`.

- [ ] **Step 1:** Implement (plain ESM JS so it runs without compilation; it imports the MCP client from `@modelcontextprotocol/sdk/client/index.js` and `streamableHttp.js`). Before writing the agent, read `node_modules/@agentclientprotocol/sdk/dist/v1/stable/acp.d.ts` for the exact `Agent` method names and `RequestPermissionRequest` shape of 2.12.
- [ ] **Step 2:** The fake agent has no tests of its own: Task 8's tests are its check. Commit it together with Task 8 (`test(core): add scripted fake ACP agent`).

### Task 7: Agent process launcher

**Files:**
- Create: `src/main/libs/ai/AiError.ts`, `src/main/libs/ai/acp/agentProcess.ts`
- Test: `tests/unit/ai/agentProcess.spec.ts`

**Interfaces:**
- Consumes: Task 2 `AiAgentConfig`, `AiErrorCode`.
- Produces:
  ```ts
  export class AiError extends Error { constructor (public code: AiErrorCode, message: string) }
  export function resolveExecutable (command: string, env: NodeJS.ProcessEnv, platform = process.platform): string | null;
  export interface AgentProcess {
     readonly stdin: Writable; readonly stdout: Readable;
     stderrTail (): string;                  // last 8 KiB, for error messages
     onExit (cb: (code: number | null, signal: string | null) => void): void;
     kill (): Promise<void>;                 // whole tree; resolves when exited (SIGKILL / taskkill /F after 3 s)
  }
  export function spawnAgent (config: AiAgentConfig, opts?: { env?: NodeJS.ProcessEnv }): AgentProcess;   // throws AiError('agent-not-found')
  ```
  `resolveExecutable`: absolute/relative paths checked as is; otherwise PATH lookup; on win32 try `PATHEXT` extensions. `spawnAgent` uses `shell: true` only when the resolved file ends in `.cmd`/`.bat` (quote arguments). Env = `process.env` minus `ELECTRON_RUN_AS_NODE` (unless explicitly set in `config.env`) plus `config.env`. Kill: win32 `taskkill /pid <pid> /T /F`; else `process.kill(-pid)` with `detached: true` spawn.

- [ ] **Step 1: Write the failing tests:** `resolves from PATH with PATHEXT` (temp dir with `agent.cmd`, `platform 'win32'` → that path); `returns null for missing command`; `spawnAgent throws agent-not-found`; `kill resolves and process is gone` (spawn `process.execPath -e "setInterval(()=>{},1000)"` with `ELECTRON_RUN_AS_NODE=1`, kill, `process.kill(pid, 0)` throws); `kills the whole tree` (parent spawns a child and prints its pid; after `kill()`, child pid is gone too); `keeps stderr tail` (child writes 20 KiB on stderr → `stderrTail().length <= 8192`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS (on Windows locally; CI runs Linux).
- [ ] **Step 5:** Commit `feat(core): add agent process launcher`.

### Task 8: ACP session

**Files:**
- Create: `src/main/libs/ai/acp/acpSession.ts`, `src/main/libs/ai/acp/permissionPolicy.ts`
- Test: `tests/unit/ai/permissionPolicy.spec.ts`, `tests/unit/ai/acpSession.spec.ts`

**Interfaces:**
- Consumes: Task 7 `spawnAgent`, `AiError`; Task 5 `startMcpHttpHost`, `toAcpMcpServer`; Task 4 `ANTARES_MCP_NAME`, `ANTARES_TOOL_NAMES`.
- Produces:
  ```ts
  // permissionPolicy.ts (pure)
  export function decidePermission (req: RequestPermissionRequest): RequestPermissionResponse;
  // acpSession.ts
  export interface AcpSessionOptions {
     agent: AiAgentConfig; mcp: McpSessionContext; cwd: string;
     onUpdate (update: SessionNotification['update']): void;
     startTimeoutMs?: number;   // default 15000
     initTimeoutMs?: number;    // default 30000
  }
  export class AcpSession {
     static start (opts: AcpSessionOptions): Promise<AcpSession>;
     prompt (text: string): Promise<{ stopReason: string }>;
     cancel (): Promise<void>;
     stop (): Promise<void>;          // kills process, closes MCP host; idempotent
     onEnded (cb: (err?: AiError) => void): void;
  }
  ```
  `decidePermission`: allow (first option of kind `allow_once`) only when the tool call is an Antares tool: `toolCall.title` or `rawInput`-less `toolCall` id/title matches `^(mcp__)?antares(__|\.|/|:)?(<tool>)$` or equals a bare tool name in `ANTARES_TOOL_NAMES` **and** `kind` is `read` / `fetch` / `other` / undefined. Everything else → `reject_once` option if present, else `{ outcome: { outcome: 'cancelled' } }`. The exact title format per adapter is verified in Phase 1 (§5.5); keep the matcher in this one function.
  `start`: spawn → `ClientSideConnection` over `ndJsonStream` → `initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })` with `initTimeoutMs` → require `agentCapabilities.mcpCapabilities.http` else `AiError('mcp-http-unsupported')` → start MCP host → `newSession({ cwd, mcpServers: [toAcpMcpServer(ep)] })`; ACP `auth_required` → `AiError('agent-auth-required')` with stderr tail. Process exit while running → `onEnded(AiError('agent-exited'))`; stream parse failure → `AiError('agent-protocol')`. Client `readTextFile`/`writeTextFile`/terminal methods are not implemented (method-not-found).

- [ ] **Step 1: Write the failing `permissionPolicy` tests:** `allows antares tool` (title `mcp__antares__describe_table`, kind `read` → `allow_once` option id); `rejects shell` (title `Bash`, kind `execute` → `reject_once`); `rejects antares-looking execute` (title `antares describe_table`, kind `execute` → reject); `cancels when no reject option`.
- [ ] **Step 2: Write the failing `acpSession` tests** with the fake agent (Task 6) and a fake reader: `describe script returns structure` (updates contain a `tool_call_update` whose text includes `"refTable"`, then `stopReason 'end_turn'`); `native tool is denied` (`native-tool` → message `permission:reject…`); `antares tool permission granted` (`permission:allow…`); `cancel ends the turn` (`cancel` script, `cancel()` → `stopReason 'cancelled'`); `crash reports agent-exited`; `garbage stdout reports agent-protocol and kills the process`; `hang-init times out` (`initTimeoutMs: 500` → `agent-init-timeout`, process gone); `no http capability` (`FAKE_AGENT_NO_HTTP=1` → `mcp-http-unsupported`, no MCP port left open); `auth required` (`FAKE_AGENT_AUTH=1` → `agent-auth-required`); `stop is idempotent and closes the MCP host` (after `stop()`, fetch to the old URL rejects).
- [ ] **Step 3:** Run both → FAIL. **Step 4:** Implement. **Step 5:** Run → PASS.
- [ ] **Step 6:** Commit `feat(core): add ACP session with native tool denial`.

### Task 9: Session manager, IPC and app lifecycle

**Files:**
- Create: `src/main/libs/ai/AgentSessionManager.ts`, `src/main/ipc-handlers/ai.ts`, `src/renderer/ipc-api/Ai.ts`
- Modify: `src/main/ipc-handlers/index.ts` (register when `process.env.ANTARES_AI === '1'`), `src/main/main.ts` (`before-quit` → `await manager.stopAll()`)
- Test: `tests/unit/ai/aiHandlers.spec.ts` (with `tests/helpers/fakeIpc.ts`)

**Interfaces:**
- Consumes: Task 8 `AcpSession`; Task 3 `clientStructureReader`; Task 2 `resolveAiPolicy`, `isAiEnabled`; `connections: Record<string, DatabaseClient>`.
- Produces:
  ```ts
  export class AgentSessionManager {
     constructor (deps: { connections: Record<string, DatabaseClient>; emit (e: AiSessionEvent): void; startSession?: typeof AcpSession.start });
     prompt (p: { workspaceUid: string; agent: AiAgentConfig; connection: antares.ConnectionParams; schema: string | null; text: string }): Promise<{ stopReason: string }>;
     cancel (workspaceUid: string): Promise<void>;
     stop (workspaceUid: string): Promise<void>;
     stopAll (): Promise<void>;
  }
  ```
  IPC channels (via `handle`): `ai-prompt`, `ai-cancel`, `ai-stop`; events to renderer: `webContents.send('ai-session-event', AiSessionEvent)`. `Ai.ts` mirrors them (`Ai.prompt(params)`, `Ai.cancel(uid)`, `Ai.stop(uid)`, `Ai.onEvent(cb): () => void`). Lazy: the session starts on the first `prompt` of a workspace and is reused; a prompt while one is running → error `A prompt is already running`. Policy off (`resolveAiPolicy(connection.ai)`) → `AiError('ai-disabled')` without spawning. Workspace disconnect (`disconnect` handler) → `stop(uid)`. `cwd` = `app.getPath('temp')/antares-ai/<workspaceUid>` (created on start), never the user's home or the app folder.

- [ ] **Step 1: Write the failing tests** with an injected `startSession` fake: `no session before first prompt` (`startSession` not called after registering handlers); `reuses the session` (two prompts → one start); `rejects concurrent prompt`; `ai-disabled does not spawn` (connection without `ai` → error envelope, `startSession` not called); `forwards updates as events` (fake emits an update → `emit` called with `{ workspaceUid, kind: 'update' }`); `stopAll stops every session`; `foreign sender rejected` (`foreignEvent` → `Unauthorized process`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; `npx tsc --noEmit -p .`; `npm run lint`.
- [ ] **Step 5:** Commit `feat(core): add AI session manager and IPC`.

### Task 10: End-to-end check and docs

**Files:**
- Create: `tests/integration/aiAgent.spec.ts`
- Modify: `AGENTS.md` (Layout: `src/main/libs/ai/`; Environment gotchas: `ANTARES_AI=1`, fake agent), `ARCHITECTURE.md` (one paragraph: ACP client + MCP server in main)

- [ ] **Step 1: Write the integration test** on SQLite (always available, no docker) and PostgreSQL: real `AgentSessionManager` with a connected client, fake agent script `describe` against `ai_child` → event stream contains the FK description; the same with `excludedTables: ['ai_child']` → tool result is the not-found text; after `stopAll()`, no child process with the fake agent's pid is alive.
- [ ] **Step 2:** `npm run test:integration -- tests/integration/aiAgent.spec.ts` → PASS; full `npm test` → PASS.
- [ ] **Step 3:** Manual check with a real agent (not in CI): `ANTARES_AI=1 npm run debug`, from DevTools `Ai.prompt(...)` against "Docker PostgreSQL" with `opencode acp` (or Copilot) — record in the PR which adapters declare `mcpCapabilities.http` and the tool-call `title` format they use for MCP tools (input for Phase 1 and `decidePermission`).
- [ ] **Step 4:** Update the docs, commit `docs: document AI agent prototype`.
