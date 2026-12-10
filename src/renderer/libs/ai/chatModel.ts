import { AiContextChipId, AiErrorCode, AiSessionEvent } from 'common/interfaces/ai';
import { parseAntaresToolName } from 'common/libs/aiToolNames';

/*
 * Chat of an AI session as a list of items, built from the ACP `session/update` notifications.
 * Pure: every function returns a new state.
 */

export type AiToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';
export interface AiPlanEntry { content: string; status: 'pending' | 'in_progress' | 'completed' }

/** Who gave an answer: icon of the agent and name of the model, shown above it (kept in saved chats) */
export interface AiAuthor { icon: string; model?: string }

export type AiChatItem =
   | { kind: 'user'; id: string; text: string; chips: AiContextChipId[] }
   | { kind: 'agent'; id: string; text: string; done: boolean; author?: AiAuthor }
   | { kind: 'thought'; id: string; text: string; done: boolean }
   | { kind: 'tool'; id: string; callId: string; title: string; toolKind: string | null; status: AiToolStatus; output: string; antaresTool: string | null }
   | { kind: 'plan'; id: string; entries: AiPlanEntry[] }
   /** `text` carries the detail of a context change (e.g. the new schema) */
   | { kind: 'notice'; id: string; code: 'context-changed' | 'ended' | 'cancelled'; text: string }
   | { kind: 'error'; id: string; code: AiErrorCode; message: string }
   /** The agent asks for access to a query tab of the user (request_tab_access) */
   | { kind: 'access'; id: string; tabUid: string; tabName: string; reason: string; status: 'open' | 'granted' | 'denied' };

/** Command declared by the agent (`available_commands_update`), typed as /name */
export interface AiAgentCommand { name: string; description: string }

/** `author`: who is answering, stamped on the agent messages that start */
export interface AiChatState { items: AiChatItem[]; busy: boolean; commands?: AiAgentCommand[]; author?: AiAuthor }

type ToolItem = Extract<AiChatItem, { kind: 'tool' }>;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Update = Record<string, any>;

let lastId = 0;
/** Id of a new chat item (unique in this run) */
export const nextId = () => `ai-${++lastId}`;

export const emptyChat = (): AiChatState => ({ items: [], busy: false });

/** Streaming text items end when something else happens */
const closeStreaming = (items: AiChatItem[]): AiChatItem[] =>
   items.map(item => (item.kind === 'agent' || item.kind === 'thought') && !item.done ? { ...item, done: true } : item);

const textOf = (content: any): string =>
   content?.type === 'text' && typeof content.text === 'string' ? content.text : '';

/** Text of the `content` of a tool call (other content kinds, like diffs, are not shown here) */
const toolOutput = (content: any[] | undefined): string | undefined =>
   Array.isArray(content)
      ? content.filter(c => c?.type === 'content').map(c => textOf(c.content)).filter(Boolean).join('\n')
      : undefined;

function appendChunk (state: AiChatState, kind: 'agent' | 'thought', text: string): AiChatState {
   if (!text) return state;
   const last = state.items.at(-1);
   if (last && last.kind === kind && !last.done)
      return { ...state, items: [...state.items.slice(0, -1), { ...last, text: last.text + text }] };

   const item: AiChatItem = kind === 'agent' && state.author
      ? { kind, id: nextId(), text, done: false, author: state.author }
      : { kind, id: nextId(), text, done: false };
   return { ...state, items: [...closeStreaming(state.items), item] };
}

function upsertTool (state: AiChatState, u: Update): AiChatState {
   const callId = String(u.toolCallId);
   const items = closeStreaming(state.items);
   // Agents may reuse call ids in later turns: a call is looked up in the current turn only
   const turnStart = items.map(i => i.kind).lastIndexOf('user');
   const index = items.findIndex((i, n) => n > turnStart && i.kind === 'tool' && i.callId === callId);
   const prev: ToolItem = index >= 0
      ? items[index] as ToolItem
      : { kind: 'tool', id: nextId(), callId, title: '', toolKind: null, status: 'pending', output: '', antaresTool: null };

   const title = typeof u.title === 'string' ? u.title : prev.title;
   const next: ToolItem = {
      ...prev,
      title,
      toolKind: u.kind ?? prev.toolKind,
      status: u.status ?? prev.status,
      output: toolOutput(u.content) ?? prev.output,
      antaresTool: parseAntaresToolName(title)
   };

   return {
      ...state,
      items: index >= 0 ? items.map((item, i) => i === index ? next : item) : [...items, next]
   };
}

function setPlan (state: AiChatState, u: Update): AiChatState {
   const entries: AiPlanEntry[] = (Array.isArray(u.entries) ? u.entries : [])
      .map((e: Update) => ({ content: String(e.content ?? ''), status: e.status ?? 'pending' }));
   const index = state.items.findIndex(i => i.kind === 'plan');
   if (index >= 0)
      return { ...state, items: state.items.map((item, i) => i === index ? { ...item, entries } as AiChatItem : item) };
   return { ...state, items: [...state.items, { kind: 'plan', id: nextId(), entries }] };
}

export function applyEvent (state: AiChatState, event: AiSessionEvent): AiChatState {
   if (event.kind === 'models') return state;
   if (event.kind === 'update') {
      const u = (event.update ?? {}) as Update;
      switch (u.sessionUpdate) {
         case 'agent_message_chunk':
            return appendChunk(state, 'agent', textOf(u.content));
         case 'agent_thought_chunk':
            return appendChunk(state, 'thought', textOf(u.content));
         case 'tool_call':
         case 'tool_call_update':
            return upsertTool(state, u);
         case 'plan':
            return setPlan(state, u);
         case 'available_commands_update':
            return {
               ...state,
               commands: (Array.isArray(u.availableCommands) ? u.availableCommands : [])
                  .map((c: Update) => ({ name: String(c.name ?? ''), description: String(c.description ?? '') }))
                  .filter((c: AiAgentCommand) => c.name)
            };
         default:
            return state;
      }
   }

   const items = closeStreaming(state.items);
   if (event.error)
      items.push({ kind: 'error', id: nextId(), code: event.error.code, message: event.error.message });
   else if (event.kind === 'ended')
      items.push({ kind: 'notice', id: nextId(), code: 'ended', text: '' });

   return { ...state, items, busy: false };
}

export function startTurn (state: AiChatState, user: { text: string; chips: AiContextChipId[] }): AiChatState {
   return {
      ...state,
      items: [...closeStreaming(state.items), { kind: 'user', id: nextId(), text: user.text, chips: user.chips }],
      busy: true
   };
}

export function endTurn (state: AiChatState, stopReason: string): AiChatState {
   const items = closeStreaming(state.items);
   if (stopReason === 'cancelled')
      items.push({ kind: 'notice', id: nextId(), code: 'cancelled', text: '' });
   return { ...state, items, busy: false };
}

export function addAccessRequest (state: AiChatState, r: { id: string; tabUid: string; tabName: string; reason: string }): AiChatState {
   return { ...state, items: [...closeStreaming(state.items), { kind: 'access', ...r, status: 'open' }] };
}

export function setAccessStatus (state: AiChatState, id: string, status: 'granted' | 'denied'): AiChatState {
   return { ...state, items: state.items.map(i => i.id === id && i.kind === 'access' && i.status === 'open' ? { ...i, status } : i) };
}

export function addNotice (state: AiChatState, code: 'context-changed', text: string): AiChatState {
   return { ...state, items: [...state.items, { kind: 'notice', id: nextId(), code, text }] };
}
