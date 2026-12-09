# AI Agents — Phase 1b (AI Tabs and Proposed Changes) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The agent can write SQL into its own query tabs and propose changes that the user reviews and runs; it learns the outcome of the user's run. Before running SQL that came from the agent, the user sees a summary of the statements and confirms destructive ones by typing the object name.

**Architecture:** Tabs live in the renderer, MCP tools in main: a small request/response bridge (`ai-tab-request` main → renderer, `ai-tab-response` renderer → main) lets the MCP tools ask the renderer to open, write, propose and report on tabs of the session's workspace. AI tabs are ordinary query tabs with an `ai` field (state `agent` / `pending` / `user`, reason, last run). A pure statement classifier (built on the editor's `sqlScanner` splitter and tokens, not regexes on raw text) feeds the run confirmation dialog. Agent SQL never runs without a user action in this phase: `preview_sql` is shown and opened in a tab, not executed (the read-only agent connection is Phase 2).

**Tech Stack:** as Phase 1a. **Spec:** `docs/superpowers/specs/2026-12-01-ai-agent-design.md` (§6.2, §6.3 tab tools, §9, §10.3). Builds on `2026-12-01-ai-agent-phase1a.md`.

## Global Constraints

- The agent never executes SQL on the user's connection in this phase: every Run is a user click/shortcut on a tab; `preview_sql` included.
- An agent can only touch tabs of its own workspace and, for writing, only its own tabs in state `agent` (§9.1). A tab the user took over answers `write_to_tab` with: `` The user took control of tab `<id>`: open a new tab with open_query_tab. ``
- Max 5 agent tabs per session; the 6th `open_query_tab` answers: `Too many AI tabs open (5): reuse one with write_to_tab.`
- SQL passed to any tool is capped at 200 000 characters: `SQL too long (max 200000 characters).`
- The bridge times out after 15 s: `Antares did not answer in time: the workspace may be closed.`
- MCP instructions list only registered tools (Claude noticed instructions naming tools that didn't exist).
- Destructive statements (`DROP DATABASE/SCHEMA/TABLE/VIEW`, `TRUNCATE`, `UPDATE`/`DELETE` without `WHERE`, `ALTER TABLE … DROP`) in AI tabs require typing the object name before Run; everything else in AI tabs needs one confirmation click with the summary (the 1a connection policy is `confirmRun: 'always'`).
- Renderer never branches on the engine: dialect from `workspace.customizations`, splitting via `sqlScanner`.
- i18n, a11y and code style rules as in Phase 1a.

## Review Focus

- **Destructive statement hidden after a comment or inside a multi-statement script** (`/* x */ DROP TABLE t; SELECT 1`) — must be listed and require the typed name (Task 2 tests).
- **`WHERE` inside a string or a comment** (`UPDATE t SET note = 'where'`) — still "without WHERE" (Task 2).
- **User edits the tab while the agent is writing** — editor read-only in `agent` state; "Take control" switches state before any user keystroke lands (Task 5).
- **Workspace closed while a bridge request is pending** — the MCP tool returns the timeout refusal, no unhandled rejection (Task 1).
- **Agent floods tabs or huge SQL** — cap and size limit refusals (Task 4).

---

### Task 1: Tab bridge

**Files:** Create `src/main/libs/ai/tabBridge.ts`; modify `src/main/ipc-handlers/ai.ts` (`ai-tab-response`), `src/main/ipc-handlers/index.ts` (send via the window), `src/renderer/ipc-api/Ai.ts` (`onTabRequest`, `respondTab`), `src/common/interfaces/ai.ts`. Test `tests/unit/ai/tabBridge.spec.ts`.

**Interfaces — Produces:**
```ts
// common/interfaces/ai.ts
export type AiTabAction =
   | { action: 'open'; sql: string; title: string }
   | { action: 'write'; tabUid: string; sql: string }
   | { action: 'propose'; sql: string; reason: string; previewSql: string }
   | { action: 'suggest'; sql: string; reason: string }
   | { action: 'result'; tabUid: string };
export interface AiTabRequest { requestId: string; workspaceUid: string; request: AiTabAction }
export type AiTabResponse = { requestId: string; ok: true; result: unknown } | { requestId: string; ok: false; error: string };
// tabBridge.ts
export interface TabBridge { request (workspaceUid: string, action: AiTabAction): Promise<unknown>; respond (response: AiTabResponse): void; cancelAll (workspaceUid: string): void }
export function createTabBridge (send: (req: AiTabRequest) => void, timeoutMs = 15000): TabBridge;
```
A response with `ok: false` rejects with `new Error(error)` (the tool turns it into a refusal); unknown `requestId` is ignored; `cancelAll` rejects pending requests of a workspace (called on session stop/disconnect).

- [ ] Tests: `resolves with the renderer result`; `rejects with the renderer error`; `times out` (fake timers, exact timeout message); `ignores unknown responses`; `cancelAll rejects pending requests of that workspace only`.
- [ ] Run → FAIL; implement; run → PASS. Commit `feat(core): add AI tab bridge between main and renderer`.

### Task 2: Statement classifier

**Files:** Create `src/common/libs/sqlStatementSummary.ts`. Test `tests/unit/common/sqlStatementSummary.spec.ts`.

**Interfaces — Produces:**
```ts
export type StatementKind = 'select' | 'insert' | 'update' | 'delete' | 'merge' | 'create' | 'alter' | 'drop' | 'truncate' | 'grant' | 'other';
export interface StatementInfo { sql: string; kind: StatementKind; destructive: boolean; noWhere: boolean; object: string | null; objectType: string | null }
export function summarizeStatements (sql: string, client: ClientCode): StatementInfo[];
export function summaryCounts (infos: StatementInfo[]): Record<string, number>;   // e.g. { DROP: 1, 'UPDATE without WHERE': 2 }
```
Split with `splitStatements` (same splitter as the editor, `GO` for SQL Server); for each statement strip comments and string/identifier literals with the scanner's tokens, take the first keyword (skipping a leading `WITH … AS (…)` CTE to the main verb), detect `WHERE` at top level, and extract the object name after `DROP <type>` / `TRUNCATE [TABLE]` / `UPDATE` / `DELETE FROM` / `ALTER TABLE` (quoted identifiers unquoted, schema prefix kept). `destructive` = drop of database/schema/table/view, truncate, update/delete with `noWhere`, `ALTER TABLE … DROP`.

- [ ] Tests (one per behavior, `pg` and `mysql` where quoting differs): `select is safe`; `drop table is destructive with its name` (`DROP TABLE IF EXISTS "shop"."users"` → object `shop.users`); `drop after a comment is found`; `update without where`; `where inside a string does not count`; `where inside a comment does not count`; `delete with where is not destructive`; `cte update with where`; `truncate`; `alter table drop column is destructive`; `multi statement script counts each`; `mssql batches split on GO`; `summaryCounts groups kinds`.
- [ ] Run → FAIL; implement; run → PASS. Commit `feat(core): classify SQL statements for AI run summaries`.

### Task 3: AI tab state and renderer actions

**Files:** Modify `src/renderer/stores/workspaces.ts` (`WorkspaceTab.ai?: AiTabState`; actions `setTabAi`, `takeTabControl`); create `src/renderer/libs/ai/tabActions.ts` (pure handler over injected deps), `src/renderer/libs/ai/tabActionsDeps.ts` (real deps); subscribe in `stores/aiChat.ts` `subscribe()`. Test `tests/unit/renderer/aiTabActions.spec.ts`.

**Interfaces — Produces:**
```ts
export interface AiTabState {
   state: 'agent' | 'pending' | 'user';
   reason?: string; previewSql?: string;
   lastRun?: { status: 'success' | 'error'; affectedRows: number | null; rows: number; error?: string; sql: string; at: number };
}
export interface TabActionDeps {
   agentTabs (workspaceUid: string): { uid: string; ai: AiTabState }[];
   newQueryTab (workspaceUid: string, content: string, title: string, ai: AiTabState): string;   // tab uid
   tab (workspaceUid: string, tabUid: string): { uid: string; content: string; type: string; ai?: AiTabState } | null;
   setContent (workspaceUid: string, tabUid: string, content: string): void;
   activeQueryTab (workspaceUid: string): { uid: string } | null;
   addSuggestion (workspaceUid: string, s: { tabUid: string; sql: string; reason: string }): void;   // chat card
}
export function handleTabAction (deps: TabActionDeps, workspaceUid: string, action: AiTabAction): unknown;   // throws Error(refusal)
```
Results: `open` → `{ tabId }` (refuses at 5 agent tabs); `write` → `{ tabId }` (refuses if tab missing, not an AI tab, or state ≠ `agent`); `propose` → `{ tabId, state: 'pending' }` (new tab, content = `sql`, title "Proposed change"); `suggest` → `{ shown: true }` (refuses without an active query tab: `No query tab is open: use open_query_tab.`); `result` → `{ state, lastRun }` (`lastRun: null` = not run yet).

- [ ] Tests: `open creates an agent tab`; `open refuses the sixth tab`; `write updates an agent tab`; `write refuses a tab the user took`; `write refuses a non-AI tab`; `propose creates a pending tab with reason and preview`; `suggest needs an active query tab`; `result reports not run yet then the last run`.
- [ ] Run → FAIL; implement; run → PASS. Commit `feat(UI): handle AI tab requests in the renderer`.

### Task 4: MCP tab tools

**Files:** Create `src/main/libs/ai/mcp/tabTools.ts`; modify `antaresMcpServer.ts` (register when the context has a bridge), `common/libs/aiToolNames.ts` (add the 5 tools, add `_` separator support for OpenCode titles), `instructions.ts` (list the real tools), `McpSessionContext` (`workspaceUid`, `tabs?: TabBridge`), `AgentSessionManager` (pass bridge, `cancelAll` on stop). Test `tests/unit/ai/mcpTabTools.spec.ts`.

Tools (zod schemas; descriptions say who runs what):
- `open_query_tab({ sql, title? })` — "Opens a new query tab with your SQL for the user. You cannot run it."
- `write_to_tab({ tab_id, sql })` — "Replaces the SQL of one of your AI tabs."
- `propose_change({ sql, reason, preview_sql })` — "Use for ANY data or structure change. The user reviews and runs it; preview_sql must select the rows the change affects."
- `suggest_edit({ sql, reason })` — "Suggests a new version of the user's active query tab; the user accepts or rejects it."
- `get_tab_result({ tab_id })` — "Outcome of the user's last run of one of your tabs."

Policy off → off refusal (as structure tools). Size cap and bridge errors → refusals with the exact copy of Global Constraints.

- [ ] Tests with InMemoryTransport + fake bridge: `open_query_tab forwards sql and title`; `refuses sql over the size cap`; `bridge error becomes a refusal`; `tools refused when policy is off`; `instructions name only registered tools` (every tool name mentioned in `ANTARES_MCP_INSTRUCTIONS` is registered); `parses OpenCode titles` (`antares_open_query_tab`).
- [ ] Run → FAIL; implement; run → PASS (also `aiAgent` integration). Commit `feat(core): add MCP tools for AI tabs`.

### Task 5: AI tabs in the query tab UI

**Files:** Modify `WorkspaceTabQuery.vue` (banner + read-only + last run recording), `Workspace.vue` (tab bar icon/class for `ai` tabs), `en-US.ts`. Test: real app (Task 8); store actions covered in Task 3.

- Tab bar: AI tabs get the `chat` icon and an `ai-tab` class (accent border); `aria-label` suffix "AI tab".
- State `agent`: editor `read-only`, banner "Written by the agent" + button **Take control** (`takeTabControl` → state `user`, focus to editor only with keyboard modality).
- State `pending`: banner with the reason, "Proposed change — review it, then run it", button **Open preview** (new user query tab with `previewSql`), editor editable.
- After every run of an AI tab, `setTabAi(… lastRun …)` with status, affected rows, row count, error, SQL actually run; a run moves `pending` → `user`.

- [ ] Implement; `npm run lint`; commit `feat(UI): show AI tabs and their states`.

### Task 6: Run confirmation for agent SQL

**Files:** Create `src/renderer/components/ModalAiRunConfirm.vue`; modify `WorkspaceTabQuery.vue` (`runQuery` asks first when `tab.ai` is set and state ≠ `user`… and also for `user` tabs created from AI: any tab with `ai`), `en-US.ts`. Test `tests/unit/renderer/aiRunConfirm.spec.ts` for the pure helper `requiredConfirmation(infos): { kind: 'none' | 'click' | 'type'; names: string[] }`.

Dialog: summary line from `summaryCounts` ("1 DROP, 2 UPDATE without WHERE"), list of statements with destructive ones highlighted; when `type` → input "Type `<name>` to confirm" per destructive object (all must match, case-sensitive as written); buttons Run / Cancel; focus trap via `useFocusTrap`.

- [ ] Tests: `safe select needs a click`; `drop needs the typed name`; `update without where needs the table name`; `several destructive statements need every name`.
- [ ] Run → FAIL; implement; run → PASS. Commit `feat(UI): confirm agent SQL before running it`.

### Task 7: Chat cards for tab tools

**Files:** Modify `WorkspaceAiPanelItem.vue`, `chatModel.ts` (suggestion item kind `suggestion` with `tabUid`, `sql`, `reason`, `status: 'open' | 'accepted' | 'rejected'`), `stores/aiChat.ts` (`acceptSuggestion`, `rejectSuggestion`), `en-US.ts`. Test additions in `aiChatModel.spec.ts` / `aiChatStore.spec.ts`.

- Tool cards: `open_query_tab` / `write_to_tab` → "SQL written in a tab" + **Go to tab**; `propose_change` → "Proposed change: waiting for you" + reason + **Review** (selects the tab); `get_tab_result` → "Run result read".
- Suggestion card: reason, SQL highlighted, **Apply** (replaces the active tab content via `setContent`, keeps undo by going through the editor's update path) / **Dismiss**.

- [ ] Tests: `suggestion item is added and accepted`; `accepting writes the tab content`; `rejected suggestion cannot be applied`.
- [ ] Run → FAIL; implement; run → PASS. Commit `feat(UI): add chat cards for AI tabs and suggestions`.

### Task 8: End-to-end and real-app check

**Files:** `tests/helpers/fakeAgent.mjs` (no change needed: `mcp` step covers the tools), `tests/integration/aiAgent.spec.ts` (bridge answered by a fake renderer), docs.

- [ ] Integration: fake agent calls `propose_change` then `get_tab_result` with a fake renderer responder → tool output contains `pending` then `lastRun: null`.
- [ ] Real app (`appDriver`, fake agent script: `open_query_tab`, `propose_change` with `UPDATE actor SET first_name = 'x'` without WHERE): tab icon and banner visible, Take control works, Run shows the dialog asking to type `actor`, Cancel leaves data untouched; screenshot each step; `ax-audit` on the dialog.
- [ ] Real agent (Claude, with permission): "propose renaming the column X" → proposal tab appears.
- [ ] Docs (ARCHITECTURE AI section: tab bridge, AI tab states, run confirmation). Full `npm test`, lint. Commit `docs: document AI tabs`.
