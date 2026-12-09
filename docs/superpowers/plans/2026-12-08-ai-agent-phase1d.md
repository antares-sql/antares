# AI Agents — Phase 1d (Tab Access, Built-in Ollama Agent, Model Choice, Chat History) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the AI tab states with a per-tab access permission (with a request tool, safe concurrent writes and a "working on this tab" animation), add a built-in agent that talks to Ollama directly, let the user pick the model of an agent, and keep a history of recent chats that can be reopened.

**Architecture:** Tab tools keep going through the tab bridge; the renderer checks access and a content version on every write. The built-in agent is a second implementation of the session interface used by `AgentSessionManager` (`prompt`, `cancel`, `stop`, `onEnded`, `agentInfo`): it runs the tool loop in main against Ollama's `/api/chat`, calls the Antares MCP server in process and emits the same `session/update` shapes as an ACP agent, so the renderer does not change. Models come from ACP `configOptions` (category `model`) or from Ollama's `/api/tags`. Chats are saved locally per connection.

**Spec:** `docs/superpowers/specs/2026-12-01-ai-agent-design.md` (§2 "agente integrato" brought forward, §9 replaced by tab access, §14 history). Decisions agreed with the user on 2026-12-08.

## Global Constraints

- The agent never runs SQL and never reads results (unchanged): `get_tab_result` returns the outcome only.
- Tabs opened by the agent get access; the user's tabs start without; access can be revoked at any time; `request_tab_access` asks in the chat (Allow / Deny), waits up to 2 minutes.
- A write must carry the `version` the agent read; if the tab changed since, it is refused: `` Tab `<id>` changed since you read it: read it again with read_tab. `` Writes go through the editor so Ctrl+Z undoes them.
- Run confirmation applies to every tab with AI access.
- Working animation: rotating accent border on the tab while the agent's turn runs and it read or wrote that tab; changed lines flash after a write; `prefers-reduced-motion` → static accent border; one screen-reader announcement per turn and tab.
- The built-in agent only has Antares tools (no shell/files): it is safe by construction; max 12 tool rounds per prompt.
- History: on by default, setting to turn it off, "Clear history", last 50 chats, never credentials.
- i18n/a11y/style rules as before. Commits: Conventional, no co-author trailer.

## Review Focus

- **User types while the agent writes the same tab** — version mismatch refusal, the user's text is never overwritten.
- **Access revoked while a request is pending** — later writes refused, no stale animation.
- **Ollama not running / model without tool support** — clear error card (`agent-not-found` / tool support message), no hang.
- **Model list unavailable before the session starts** — selector hidden until the agent declares models.
- **History file grows** — capped at 50 chats; reopening a chat sends its transcript to the new session.

---

### Task 1: Tab access model (tools, renderer, UI, animation)
- `AiTabState` → `{ access: boolean; title?; reason?; previewSql?; lastRun? }`; migrate stored tabs (`agent`/`pending` → access, `user` → none).
- `common/libs/textVersion.ts`: `textVersion(text): string` (stable hash).
- Tools: `list_tabs` (id, name, access, active), `read_tab` → `{ tabId, sql, version }`, `write_to_tab({ tab_id, sql, version })`, `open_query_tab` → `{ tabId, version }`, `propose_change` (unchanged, tab with access), `request_tab_access({ tab_id, reason })` (bridge timeout 120 s), `get_tab_result`; `suggest_edit` removed (chat suggestion item and code removed).
- Renderer: `tabActions.ts` rewritten for access + versions; access request item in the chat (Allow / Deny); banner "The AI agent can read and write this tab" + **Revoke access**; tab context menu entry Allow/Revoke AI access; agent writes applied through the query editor (undoable).
- Animation: `aiChat` store keeps the tabs touched in the running turn; tab bar `ai-working` class with a rotating conic-gradient border (`@property --ai-angle`); changed lines decorated after an agent write (fade 1 s); reduced motion → static border; announcement.
- Tests: tab actions (access, versions, request flow), tools, model migration, store working tabs. Real app check + screenshots.

### Task 2: Built-in Ollama agent
- `AiAgentConfig.kind?: 'acp' | 'ollama'`, `endpoint?`, `model?`; preset "Ollama (built-in)" in the settings with endpoint `http://127.0.0.1:11434`.
- `src/main/libs/ai/builtin/ollamaSession.ts`: same interface as `AcpSession`; `/api/chat` streaming with `tools` from the MCP server (`listTools` → Ollama tool schema), tool loop, `thinking` → `agent_thought_chunk`, cancel via `AbortController`, system message = MCP instructions.
- Manager picks the implementation by `kind`; `testAgent` supports it (lists models, checks `/api/version`).
- Tests with a fake Ollama HTTP server (streamed chunks, a tool call round, abort, server down, model without tools).

### Task 3: Model choice
- ACP: read `configOptions` (category `model`) from `session/new` and `config_option_update`; event `ai-session-event` kind `info` with `{ models, current }`; IPC `ai-set-model` → `session/set_config_option`. Ollama: `/api/tags`, applies to the next request.
- Last choice per agent saved in the agent's `model` (as for Ollama) and re-applied on new sessions; a change is switched in the live session (no restart).
- Model select next to Send (the header is too narrow), hidden while fewer than two models are known.
- Tests: model extraction from config options, re-apply on start, store/UI wiring.

### Task 4: Chat history
- Separate store file `ai-chats` (electron-store): `{ id, connectionUid, agentId, title, createdAt, updatedAt, items }`, 50 max (oldest dropped); saved at the end of each turn.
- Chat header: history button → list of recent chats of the connection (title, date, agent), open / delete; *New chat* starts a new id.
- Settings: "Save chat history" switch (default on) and "Clear history".
- Reopened chat: items restored, the next prompt sends the transcript (existing mechanism).
- Tests: storage cap, title from first message, reopen + transcript, setting off saves nothing.

Each task ends with lint, `tsc`, unit tests, real-app check where visible, and its own commit(s).
