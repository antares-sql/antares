# AI Agents — Phase 1c (Chat UI and Agent Management) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The chat looks and behaves like the rest of Antares in every theme, lets the user switch agent, mention tables with `@` and use the agent's `/` commands; the settings manage several agents (edit, duplicate, delete, test launch) and say clearly which ones Antares cannot restrict; proposed edits show a diff.

**Architecture:** Visual work follows DESIGN.md (theme tokens, Spectre patterns, dense `0.7rem`, empty states). New behavior lives in pure modules tested in isolation (`mentions.ts`, `lineDiff.ts`, chat model commands) and in one new IPC channel (`ai-test-agent`) that starts an agent, reads its `initialize` answer and stops it.

**Tech Stack:** as Phase 1b. **Spec:** `docs/superpowers/specs/2026-12-01-ai-agent-design.md` §8 (chips, `@table`), §12 (agent selector, commands, empty states). Builds on `2026-12-01-ai-agent-phase1b.md`.

## Global Constraints

- Only existing theme tokens (`--bg-app/panel/surface/raised`, `--text`, `--text-muted`, `--border`, `--border-subtle`, `--separator`, `--radius`, `--primary-color*`, status tokens only for status). No hex values.
- Checked in the dark and the light theme (screenshots).
- `@` and `/` suggestion lists are ARIA listboxes driven from the textarea (`aria-activedescendant`, Up/Down/Enter/Tab/Escape), mouse unchanged.
- Agents without preset hardening (custom ones) always show: "Antares cannot stop this agent from using its own tools (shell, files, web)". Unsafe presets stay disabled.
- `ai-test-agent` never sends a prompt: initialize + session/new + stop, timeout 30 s.
- i18n/a11y/style rules as before. Commits: Conventional, no co-author trailer.

## Review Focus

- **`@` inside an email or a SQL string in the prompt** (`user@example.com`) — no suggestion list unless `@` starts a word.
- **Schema with thousands of tables** — suggestions limited to 8, filtered by prefix then substring.
- **Agent switched while a prompt runs** — selector disabled while busy.
- **Test launch of an agent that never answers** — times out with `agent-init-timeout`, no orphan process.
- **Diff of a huge tab** — diff limited to 2 000 lines per side, otherwise the card shows the new SQL only.

---

### Task 1: Theme-correct styles of the AI UI
Files: `WorkspaceAiPanel.vue`, `WorkspaceAiPanelItem.vue`, `WorkspaceTabQuery.vue` (banner), `ModalAiRunConfirm.vue`.
- Replace undefined tokens: panel background `--bg-panel`, borders `--border-subtle`, user message and code blocks `--bg-raised`, secondary text `--text-muted`, radii `var(--radius)`.
- Messages: user message as a right-aligned block with `--bg-raised` and radius; agent text full width; tool calls as compact rows (`0.7rem`, icon + label + status, `cut-text` with `title`); plan as a checklist; errors as Spectre `toast toast-error`.
- Empty states (no agent, connection off, empty chat) with Spectre `.empty` + 48px icon + `.empty-title h5` + `.empty-action`.
- Typing indicator: `.loading` inline, hidden animation under `prefers-reduced-motion`.
- Check: `npm run lint`; screenshots dark + light. Commit `fix(UI): use theme tokens and Antares patterns in the AI chat`.

### Task 2: Agent selector in the chat header
Files: `WorkspaceAiPanel.vue`, `en-US.ts`.
- `BaseSelect` (`small-select`) with the configured agents; changing it calls `settingsStore.changeAiAgent(id)` (the manager restarts the session on the next prompt when the agent changes); disabled while busy; option to open the settings.
- Commit `feat(UI): switch AI agent from the chat`.

### Task 3: `@table` mentions
Files: create `src/renderer/libs/ai/mentions.ts`, `src/renderer/components/WorkspaceAiPanelSuggestions.vue`; modify `promptContext.ts` (`tables: string[]` → text block `Tables mentioned by the user: a.b, c.d (read them with describe_table).`), `stores/aiChat.ts` (mentioned tables per workspace as chips `table:<schema>.<name>`), `WorkspaceAiPanel.vue`. Tests `tests/unit/renderer/aiMentions.spec.ts`, additions to `aiPromptContext.spec.ts`.
```ts
export function mentionAt (text: string, caret: number, trigger: '@' | '/'): { start: number; query: string } | null;
export function tableSuggestions (tables: { schema: string; name: string }[], query: string, limit = 8): { schema: string; name: string }[];
```
`mentionAt('@'):` trigger at word start (start of text or after whitespace), query = chars up to the caret, no whitespace inside. `'/'`: only at position 0. Suggestions: prefix matches first, then substring, case-insensitive, same schema first.
- Tests: `finds @ at word start`; `ignores email addresses`; `stops at whitespace`; `slash only at the start`; `prefix before substring`; `limits results`; `prompt lists mentioned tables`.
- Commit `feat(UI): mention tables in the AI chat with @`.

### Task 4: Agent `/` commands
Files: `chatModel.ts` (`commands: { name: string; description: string }[]` from `available_commands_update`), `WorkspaceAiPanel.vue` (same suggestion list on `/`). Tests in `aiChatModel.spec.ts`: `stores available commands`, `replaces commands on a new update`.
- Commit `feat(UI): suggest the AI agent commands`.

### Task 5: Agents management in the settings
Files: `ModalSettingsAi.vue` (list of configured agents with Edit / Duplicate / Delete / Test, add from preset or custom, the no-hardening warning for custom agents), `src/main/ipc-handlers/ai.ts` + `AgentSessionManager` or a function `testAgent(agent)` in `acp/` (`ai-test-agent` → `{ name, version, mcpHttp, embeddedContext }` or the `AiError`), `ipc-api/Ai.ts`, `agentSettings.ts` (`duplicateAgent`). Tests: `aiSettings.spec.ts` (`duplicate gets a new id and a copy name`), `agentPresets.spec.ts` (`testAgent reports the fake agent info`, `testAgent refuses unsafe presets`).
- Commit `feat(UI): manage and test AI agents in the settings`.

### Task 6: Diff of suggested edits
Files: create `src/renderer/libs/ai/lineDiff.ts`; modify `WorkspaceAiPanelItem.vue` (suggestion card shows the diff against the tab's current SQL), `chatDeps.ts` (`tabContent(uid, tabUid)`). Test `tests/unit/renderer/aiLineDiff.spec.ts`.
```ts
export type DiffLine = { type: 'same' | 'add' | 'del'; text: string };
export function lineDiff (before: string, after: string, maxLines = 2000): DiffLine[] | null;   // null = too big
```
LCS over lines. Tests: `equal texts are all same`; `detects added and removed lines`; `null over the limit`.
- Commit `feat(UI): show the diff of AI suggested edits`.

### Task 7: Polish leftovers, real app, docs
- Chat chip and window title use the AI tab title; tool card of a refused tool shows the refusal (output text) instead of a plain "Done".
- Real app (appDriver, fake agent): dark + light screenshots of panel, empty states, selector, `@` list, settings list; `ax-audit`; keyboard walk of the suggestion list.
- Docs (ARCHITECTURE AI section), full tests, lint. Commit `docs: document the AI chat UI`.
