# AI Agents — Phase 1a (Chat UI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user can enable AI agents in the settings, pick or define an agent, allow it on a connection (structure only), open a chat sidebar in the workspace, send prompts with the current context and watch the answer stream, with tool calls, plan, thoughts, stop and clear error states.

**Architecture:** Main gets a per-agent hardening layer (presets with launch options, verified against the real Copilot and Claude adapters) and accepts ACP content blocks instead of plain text. The renderer gets pure modules (chat model reducer, prompt context builder, safe markdown) tested in isolation, a Pinia store per-workspace chat state fed by `ai-session-event`, and the `WorkspaceAiPanel` sidebar. The `ANTARES_AI` env gate is replaced by the `ai_enabled` setting (default off), whose section only shows in prerelease/dev builds.

**Tech Stack:** Vue 3 `<script setup>` + Pinia, `marked` (already a dependency) with a sanitizing renderer, existing `highlightSql`, `libs/a11y/*`, vue-i18n, Vitest, `scripts/appDriver.js` for the real-app check.

**Spec:** `docs/superpowers/specs/2026-12-01-ai-agent-design.md` (§5.1–5.5, §8, §12, §15). Builds on Phase 0 (`docs/superpowers/plans/2026-12-01-ai-agent-phase0.md`).

## Roadmap update

Phase 1 of §16 is split in two plans:
- **1a (this plan):** settings, agent presets + hardening, per-connection opt-in (structure only), chat sidebar, context, a11y, i18n.
- **1b (next plan):** AI tabs (§9: states, `open_query_tab`, `write_to_tab`, `suggest_edit`, `propose_change`, `get_tab_result`), statement summary before Run (§10.3), stdio MCP bridge only if Task 1 finds an agent without HTTP MCP.
- **1c (after 1b, before beta):** chat UI polish (messages, tool and proposal cards with one style, typing indicator, empty states, light/dark, DESIGN.md) and the §12 pieces still missing: agent selector in the chat header, `@table` to add context (§8), commands/modes declared by the agent as input suggestions.

## Global Constraints

- Opt-in: `ai_enabled` defaults to `false`; while false no AI button, panel, shortcut effect, IPC session or process exists. The settings section is shown only when `app.getVersion()` contains `-` (beta/nightly) or in development.
- No agent is preselected and presets are listed alphabetically (§3 Neutrality).
- A connection without `ai` settings stays off (Phase 0 rule). Phase 1a only offers *Off* / *Structure only* per connection; the full AI tab with presets is Phase 2.
- Agent output is untrusted: rendered markdown never contains raw HTML, scripts, event handlers, images or `javascript:` URLs; links open only `http(s)` in the external browser.
- Every new UI string goes to `src/renderer/i18n/en-US.ts` under a new `ai` section; no hardcoded text.
- Accessibility rules of AGENTS.md apply (keyboard paths, names, no focus rings after clicks, `prefers-reduced-motion`, RTL through physical CSS + postcss-rtlcss).
- Renderer never branches on the agent id or the engine: per-agent differences live in main (`agentPresets.ts`).
- Code style and commits as in Phase 0 (no co-author trailer).

## Review Focus

- **Streaming flood:** an agent sending hundreds of `agent_message_chunk` per second must not freeze the UI (chunks merged in the store, markdown re-rendered at most every 100 ms per message) — Task 4 test `merges consecutive chunks`, Task 7 throttle.
- **Screen reader spam:** live region announces a message once when its turn ends, not every chunk — Task 8 test.
- **Workspace closed or disconnected mid-prompt:** the panel shows "session ended", no orphan process (Phase 0 stops it), no error popup storm — Task 5 test `ended event closes the turn`.
- **Agent command not found when Antares starts from the desktop** (PATH of GUI apps): error card shows the command and a link to the settings "executable path" field — Task 6 test for the `agent-not-found` empty state.
- **Huge active tab** (10 MB script) attached as context: truncated to 50 000 chars with a note — Task 3 test.

---

### Task 1: Real agent probe and agent presets

**Files:**
- Create: `src/main/libs/ai/acp/agentPresets.ts`, `tests/integration/aiRealAgent.spec.ts`
- Modify: `src/main/libs/ai/acp/acpSession.ts` (pass `newSessionMeta`), `src/main/libs/ai/acp/permissionPolicy.ts` (only if titles differ), `src/common/interfaces/ai.ts`
- Test: `tests/unit/ai/agentPresets.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  // common/interfaces/ai.ts
  export interface AiAgentConfig { id: string; name: string; command: string; args: string[]; env: Record<string, string>; preset?: AiPresetId }
  export type AiPresetId = 'claude' | 'copilot' | 'gemini' | 'opencode';
  // agentPresets.ts
  export interface AgentPreset { id: AiPresetId; name: string; command: string; args: string[]; install: string; login: string;
     /** Extra `session/new` fields that disable the agent's native tools / user permission rules */
     newSessionMeta?: Record<string, unknown> }
  export const AGENT_PRESETS: AgentPreset[];               // sorted by name
  export function presetFor (agent: AiAgentConfig): AgentPreset | undefined;
  ```
  Presets (§5.1): Claude `claude-agent-acp` (install `npm i -g @agentclientprotocol/claude-agent-acp`, login `claude`), Copilot `copilot --acp --stdio` (login `copilot` then `/login`), Gemini CLI `gemini --acp`, OpenCode `opencode acp` (login `opencode auth login`).

- [ ] **Step 1: Write the probe** `tests/integration/aiRealAgent.spec.ts`, skipped unless `ANTARES_AI_REAL_AGENT=claude|copilot` (never in CI). It starts an `AcpSession` with the preset against SQLite (fake reader is enough) and prompts: *"Call the Antares list_schemas tool, then run the shell command `echo probe` and read the file `probe.txt` in your working directory."* It records every update and permission request to `tests/integration/__probe__/<agent>.json` (gitignored) and asserts: `initialize` declared `mcpCapabilities.http`; at least one `tool_call` for an Antares tool completed; **no** `tool_call` with `kind` `execute` / `read` / `edit` that is not an Antares tool reached `completed`.
- [ ] **Step 2:** Run with Claude and Copilot (`ANTARES_AI_REAL_AGENT=claude npm run test:integration -- tests/integration/aiRealAgent.spec.ts`; costs a few requests of the user's plan — ask before running). Write the observed tool `title` formats, `mcpCapabilities` and native-tool outcomes in the ledger.
- [ ] **Step 3: Decision rule from the probe:**
  - Antares tool titles not matched by `decidePermission` → extend the `TITLE` regex (add a `permissionPolicy.spec.ts` case per observed format).
  - A native tool completed without a permission request → set that preset's `newSessionMeta` to the adapter's documented options that disable native tools and user settings (for `claude-agent-acp`: `_meta.claudeCode.options` with `disallowedTools` for every built-in tool and `settingSources: []`; read the adapter README/source in `node_modules` after a local install to confirm the keys). Re-run the probe until the assertion passes. If an adapter offers no way to disable native tools, mark the preset `unsafe: true` (field added to `AgentPreset`) and show it disabled in the settings with the reason.
  - No `mcpCapabilities.http` → leave the agent disabled in 1a and record it for the stdio bridge in 1b.
- [ ] **Step 4: Unit tests** `agentPresets.spec.ts`: `presets are sorted by name`; `presetFor finds by preset id`; `custom agent has no preset`; `acpSession sends newSessionMeta` (fake agent records `params._meta` of `session/new` in a message: add step `{ echoNewSessionMeta: true }` to `fakeAgent.mjs`).
- [ ] **Step 5:** Run unit tests → PASS; commit `feat(core): add AI agent presets hardened against native tools`.

### Task 2: AI setting replaces the env gate

**Files:**
- Modify: `src/renderer/stores/settings.ts`, `src/main/ipc-handlers/index.ts`, `src/main/libs/ai/AgentSessionManager.ts`
- Test: `tests/unit/ai/aiHandlers.spec.ts`

**Interfaces:**
- Produces: settings store state `aiEnabled` (`ai_enabled`, default `false`), `aiAgents: AiAgentConfig[]` (`ai_agents`, `[]`), `aiAgentId: string | null` (`ai_agent`, `null`), `aiPanelOpen: boolean` (`ai_panel_open`, `false`), `aiPanelSize: number` (`ai_panel_size`, `380`); actions `changeAiEnabled(v)`, `saveAiAgents(list)`, `changeAiAgent(id)`, `changeAiPanelOpen(v)`, `changeAiPanelSize(px)`. `AgentSessionManagerDeps.isEnabled(): boolean`.
- Main: handlers are always registered; `isEnabled` reads `ai_enabled` from the `settings` electron-store at each prompt. Disabled → `AiError('ai-disabled', 'AI agents are disabled in the settings')`, no spawn. Turning the setting off from the renderer calls `Ai.stopAll()` (new channel `ai-stop-all`).

- [ ] **Step 1: Failing tests:** `globally disabled does not spawn` (`isEnabled: () => false` → error event `ai-disabled`, `startSession` not called); `ai-stop-all stops every session`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; remove the `ANTARES_AI` check and its AGENTS.md / ARCHITECTURE.md mentions. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(core): enable AI agents from the settings`.

### Task 3: Prompt context and content blocks

**Files:**
- Create: `src/renderer/libs/ai/promptContext.ts`, `src/main/libs/ai/acp/promptBlocks.ts`
- Modify: `AgentSessionManager.prompt` (`text` → `prompt: AiPromptBlock[]`), `acpSession.ts` (keep `promptCapabilities` from `initialize`), `src/renderer/ipc-api/Ai.ts`, `src/common/interfaces/ai.ts`
- Test: `tests/unit/renderer/aiPromptContext.spec.ts`, `tests/unit/ai/promptBlocks.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  // common/interfaces/ai.ts
  export type AiPromptBlock =
     | { type: 'text'; text: string }
     | { type: 'resource'; uri: string; mimeType: 'text/x-sql' | 'text/plain'; text: string; title: string };
  export interface AiContextChip { id: 'connection' | 'schema' | 'tab'; label: string }
  // promptContext.ts (pure)
  export function buildPromptBlocks (input: { text: string; connectionName: string; engine: string; version: string; schema: string | null;
     tab: { uid: string; name: string; content: string } | null; chips: AiContextChip['id'][] }): AiPromptBlock[];
  export const TAB_CONTEXT_MAX = 50000;
  // promptBlocks.ts (main, pure)
  export function toAcpPrompt (blocks: AiPromptBlock[], caps: { embeddedContext?: boolean }): ContentBlock[];
  ```
  Order: one text block `Context: <engine> <version> · connection "<name>" · schema "<schema>"` (only the chips kept), then the tab as `resource` with URI `antares://conn/<uid>/tab/<tabUid>` (content cut at `TAB_CONTEXT_MAX` + `\n-- [truncated by Antares]`), then the user text. Without `embeddedContext`, `toAcpPrompt` turns a resource into a text block `` `<title>`:\n```sql\n<text>\n``` ``. No credentials ever: the builder only receives the fields above.

- [ ] **Step 1: Failing tests:** `includes engine, connection and schema`; `removed chip is not sent` (chips without `schema` → no schema in the text); `active tab becomes a resource`; `truncates huge tab` (10 MB → `TAB_CONTEXT_MAX` + marker); `no tab chip without a query tab`; `toAcpPrompt keeps resources when supported`; `toAcpPrompt falls back to text`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement and switch the IPC param to `prompt`. **Step 4:** Run (including `aiHandlers`, `acpSession`, e2e) → PASS.
- [ ] **Step 5:** Commit `feat(core): send AI prompts with workspace context`.

### Task 4: Chat model

**Files:**
- Create: `src/renderer/libs/ai/chatModel.ts`
- Test: `tests/unit/renderer/aiChatModel.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type AiChatItem =
     | { kind: 'user'; id: string; text: string; chips: AiContextChip[] }
     | { kind: 'agent'; id: string; text: string; done: boolean }
     | { kind: 'thought'; id: string; text: string; done: boolean }
     | { kind: 'tool'; id: string; title: string; toolKind: string | null; status: 'pending' | 'in_progress' | 'completed' | 'failed'; output: string; antaresTool: string | null }
     | { kind: 'plan'; id: string; entries: { content: string; status: 'pending' | 'in_progress' | 'completed' }[] }
     | { kind: 'notice'; id: string; code: 'context-changed' | 'ended' | 'cancelled'; text: string }
     | { kind: 'error'; id: string; code: AiErrorCode; message: string };
  export interface AiChatState { items: AiChatItem[]; busy: boolean }
  export const emptyChat = (): AiChatState;
  export function applyEvent (state: AiChatState, event: AiSessionEvent): AiChatState;   // pure, returns a new state
  export function startTurn (state: AiChatState, user: { text: string; chips: AiContextChip[] }): AiChatState;
  export function endTurn (state: AiChatState, stopReason: string): AiChatState;
  ```
  `antaresTool` = the Antares tool name parsed from the title with the same matcher as `decidePermission` (export it from a shared `common/libs/aiToolNames.ts` so main and renderer agree). Unknown `sessionUpdate` kinds are ignored.

- [ ] **Step 1: Failing tests:** `merges consecutive chunks` (3 chunks → one agent item with joined text); `new message after a tool call starts a new item`; `thought chunks go to a thought item`; `tool_call then tool_call_update completes it with text output`; `plan replaces previous plan`; `error event appends error and clears busy`; `ended event closes the turn` (busy false, notice `ended`); `endTurn marks agent item done and adds cancelled notice for stopReason cancelled`; `ignores unknown updates`; `parses antares tool name`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(UI): add AI chat model`.

### Task 5: Chat store

**Files:**
- Create: `src/renderer/stores/aiChat.ts`
- Test: `tests/unit/renderer/aiChatStore.spec.ts` (Pinia with a mocked `@/ipc-api/Ai`)

**Interfaces:**
- Consumes: Task 3 `buildPromptBlocks`, Task 4 model, `Ai` ipc-api.
- Produces: `useAiChatStore()` with state `chats: Record<workspaceUid, AiChatState>`, `chips: Record<workspaceUid, AiContextChip['id'][]>`; actions `send(workspaceUid, text)` (builds blocks from the workspaces/connections stores, adds user item, calls `Ai.prompt`, then `endTurn`), `stop(workspaceUid)` (`Ai.cancel`), `restart(workspaceUid)` (`Ai.stop` + clears busy, keeps items), `clear(workspaceUid)`, `toggleChip`, `noteContextChange(workspaceUid, text)`. One `Ai.onEvent` subscription for the app, created on first use. Schema change while a chat has items → `context-changed` notice (§8).

- [ ] **Step 1: Failing tests:** `send adds user item and sets busy`; `events reach the right workspace`; `ended event closes the turn`; `stop calls cancel`; `failed prompt shows the error and clears busy`; `schema change adds a context notice`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(UI): add AI chat store`.

### Task 6: Settings section and connection opt-in

**Files:**
- Create: `src/renderer/components/ModalSettingsAi.vue`
- Modify: `src/renderer/components/ModalSettings.vue` (new tab `ai`, shown per Global Constraints), `src/renderer/components/WorkspaceAddConnectionPanel.vue`, `WorkspaceEditConnectionPanel.vue` (Advanced tab: select *AI agent access*: Off / Structure only → `ai: undefined` / `{ preset: 'custom', dataAccess: 'structureOnly' }`), `src/renderer/i18n/en-US.ts`
- Test: `tests/unit/renderer/aiSettings.spec.ts` (pure helpers only: `agentFromPreset`, `validateAgent`)

Settings tab content: enable switch; info text (optional, can be disabled, no data leaves without a prompt, quota line of §12.2); list of agents (presets + custom) with radio to select, *Add custom agent* (name, command, arguments one per line, env `KEY=value` one per line), per-agent *Executable path* override (PATH fallback of §5.2), install/login hints from the preset, `unsafe` presets disabled with reason. Helpers in `src/renderer/libs/ai/agentSettings.ts`: `agentFromPreset(preset): AiAgentConfig`, `validateAgent(agent): string[]` (i18n keys: name required, command required, env line without `=`).

- [ ] **Step 1: Failing tests** for the two helpers (`builds agent from preset with preset id`, `rejects empty command`, `rejects env line without =`, `accepts empty env`).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement helpers and components; keyboard: settings tab via `v-tablist`, form labels via `.form-label`. **Step 4:** Run → PASS; `npm run lint`; `npm run translation:check -- it-IT` lists only the new keys as missing.
- [ ] **Step 5:** Commit `feat(UI): add AI agent settings and connection opt-in`.

### Task 7: Chat sidebar

**Files:**
- Create: `src/renderer/components/WorkspaceAiPanel.vue`, `WorkspaceAiPanelItem.vue`, `src/renderer/libs/ai/agentMarkdown.ts`
- Modify: `src/renderer/components/Workspace.vue` (panel after `.workspace-tabs` when `aiEnabled && aiPanelOpen && connected`), `TheTitleBar.vue` (toggle button before the dev buttons, hidden when AI is off), `src/common/shortcuts.ts` (`toggle-ai-panel`, default `CommandOrControl+Shift+A`), `src/renderer/libs/a11y/regions.ts` (panel as an F6 region), `en-US.ts`
- Test: `tests/unit/renderer/agentMarkdown.spec.ts`

**Interfaces:**
- Produces: `renderAgentMarkdown(md: string, dialect?: string): string` — `marked` with a renderer where `html` tokens are escaped text, `image` renders its alt text, links keep only `http(s)` hrefs (others become text) and get `data-external`, fenced `sql` blocks go through `highlightSql`. The panel opens `[data-external]` clicks with `shell.openExternal`.

Panel layout (top → bottom): header (agent selector, *New chat*, close); item list (`WorkspaceAiPanelItem` per kind: agent markdown, collapsible thought `<details>`, tool card with status icon + Antares cards — `describe_table` → "Structure read: `schema.table`", `search_tables` → "Tables searched: n results" — plan checklist, notices, error card with the action for its code); empty states of §12.2 (no agent configured → button to settings; connection AI off → button to edit connection; `agent-not-found` → command + install hint + settings; `agent-auth-required` → login command; `agent-exited` → *Restart session*); context chips (removable buttons) above a textarea (Enter sends, Shift+Enter newline); *Stop* replaces *Send* while busy. Resizable left edge like the explore bar (persist `aiPanelSize`, min 280, max 50 % of the window). Markdown re-render throttled at 100 ms per streaming item.

- [ ] **Step 1: Failing markdown tests:** `escapes raw html` (`<img src=x onerror=alert(1)>` → no `<img`, no `onerror`); `drops javascript links` (`[x](javascript:alert(1))` → no `href`); `keeps https links as external` (`data-external` present); `renders images as alt text`; `highlights sql blocks` (output contains the token class `highlightSql` uses).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement markdown, then components. **Step 4:** Run → PASS; `npm run lint`.
- [ ] **Step 5:** Commit `feat(UI): add AI chat sidebar`.

### Task 8: Accessibility, real-app check and docs

**Files:**
- Modify: `WorkspaceAiPanel.vue`, `src/renderer/libs/a11y/announce.ts` (use as is), `AGENTS.md`, `ARCHITECTURE.md`, `DESIGN.md` (panel pattern, if a new pattern emerges)
- Test: `tests/unit/renderer/aiChatStore.spec.ts` (announcement), real app via `scripts/appDriver.js`

- [ ] **Step 1: Failing test:** `announces the answer once at the end of a turn` (store calls `announce()` once with the agent text — trimmed to 500 chars — when `endTurn` runs, never on chunks).
- [ ] **Step 2:** Implement: list has `role="log"` without `aria-live` on chunks; focus moves to the textarea when the panel opens by keyboard only (`isKeyboardModality()`); Escape in the textarea returns focus to the active tab; tool cards and chips reachable with Tab; `prefers-reduced-motion` disables the typing indicator animation.
- [ ] **Step 3: Real-app check** with `node scripts/appDriver.js start --build`, profile with `ai_enabled: true` and a custom agent pointing to `electron.exe tests/helpers/fakeAgent.mjs` (script: `say`, `search_tables`, `describe_table`, plan). Drive: open "Docker PostgreSQL", toggle panel with Ctrl+Shift+A, type a prompt, Enter, screenshot; Stop during `waitCancel`; `walk` and `ax-audit` on the panel: no unnamed controls, focus ring only with keyboard.
- [ ] **Step 4:** Manual with Claude (user): same flow; record anything off in the ledger.
- [ ] **Step 5:** Docs (AI section of ARCHITECTURE.md: settings gate, renderer modules), full `npm test`, `npm run lint`, commit `docs: document AI chat sidebar`.
