import { AiContextChipId } from 'common/interfaces/ai';
import { defineStore } from 'pinia';

import { chatDeps } from '@/libs/ai/chatDeps';
import { addNotice, addSuggestion, AiChatItem, AiChatState, applyEvent, emptyChat, endTurn, setSuggestionStatus, startTurn } from '@/libs/ai/chatModel';
import { buildPromptBlocks, conversationTranscript } from '@/libs/ai/promptContext';

const ALL_CHIPS: AiContextChipId[] = ['connection', 'schema', 'tab'];
/** Longest announcement of an answer for screen readers */
const ANNOUNCE_MAX = 500;

/** The store instance listening to session events (one per Pinia instance: tests create several) */
let subscribed: { store: unknown; unsubscribe: () => void } | null = null;

/** Chat of the AI session of each workspace */
export const useAiChatStore = defineStore('aiChat', {
   state: () => ({
      chats: {} as Record<string, AiChatState>,
      chips: {} as Record<string, AiContextChipId[]>,
      /** Tables mentioned with @ for the next message (schema.table) */
      mentions: {} as Record<string, string[]>,
      /** Agent of the live session of each workspace that has seen the whole chat (null = no such session) */
      sessionAgents: {} as Record<string, string | null>,
      /** Last schema seen by each chat, to notice context changes */
      schemas: {} as Record<string, string | null>
   }),
   getters: {
      chat: state => (uid: string): AiChatState => state.chats[uid] ?? emptyChat(),
      chipsOf: state => (uid: string): AiContextChipId[] => state.chips[uid] ?? ALL_CHIPS,
      mentionsOf: state => (uid: string): string[] => state.mentions[uid] ?? []
   },
   actions: {
      /** Events of every session reach the chat of their workspace */
      subscribe () {
         if (subscribed?.store === this) return;
         subscribed?.unsubscribe();
         subscribed = {
            store: this,
            unsubscribe: chatDeps.onEvent(event => {
               this.chats[event.workspaceUid] = applyEvent(this.chat(event.workspaceUid), event);
               if (event.kind === 'ended') this.sessionAgents[event.workspaceUid] = null;
            })
         };
      },

      async send (uid: string, text: string) {
         const agent = chatDeps.agent();
         const context = chatDeps.workspaceContext(uid);
         if (!agent || !context || !text.trim() || this.chat(uid).busy) return;

         this.subscribe();
         const chips = this.chipsOf(uid);
         // A session that did not see the chat (other agent, restarted) gets it as context
         const earlier = this.chat(uid).items;
         const history = earlier.length && this.sessionAgents[uid] !== agent.id ? conversationTranscript(earlier) : '';
         this.chats[uid] = startTurn(this.chat(uid), { text, chips });
         this.schemas[uid] = context.schema;

         const prompt = buildPromptBlocks({
            text,
            connectionUid: uid,
            connectionName: context.connection.name,
            engine: context.engine,
            version: context.version,
            schema: context.schema,
            tab: context.tab,
            chips,
            tables: this.mentionsOf(uid),
            history
         });
         this.mentions[uid] = [];

         const { status, response } = await chatDeps.prompt({ workspaceUid: uid, agent, connection: context.connection, schema: context.schema, prompt });

         if (status === 'success') {
            this.sessionAgents[uid] = agent.id;
            this.chats[uid] = endTurn(this.chat(uid), response.stopReason);
            const answer = this.chat(uid).items.filter((i: AiChatItem) => i.kind === 'agent').at(-1);
            if (answer && answer.kind === 'agent') chatDeps.announce(answer.text.slice(0, ANNOUNCE_MAX));
         }
         else if (this.chat(uid).busy) {
            // Failures that main didn't report as a session event (e.g. IPC errors)
            this.chats[uid] = applyEvent(this.chat(uid), {
               workspaceUid: uid,
               kind: 'error',
               error: { code: 'agent-protocol', message: String(response) }
            });
         }
      },

      async stop (uid: string) {
         await chatDeps.cancel(uid);
      },

      /** Kills the agent: the next prompt starts a new session (the chat stays) */
      async restart (uid: string) {
         await chatDeps.stop(uid);
         this.sessionAgents[uid] = null;
         this.chats[uid] = { ...this.chat(uid), busy: false };
      },

      addSuggestion (uid: string, suggestion: { tabUid: string; sql: string; reason: string }) {
         this.chats[uid] = addSuggestion(this.chat(uid), suggestion);
      },

      acceptSuggestion (uid: string, itemId: string) {
         const item = this.chat(uid).items.find((i: AiChatItem) => i.id === itemId);
         if (!item || item.kind !== 'suggestion' || item.status !== 'open') return;
         chatDeps.applySuggestion(uid, item.tabUid, item.sql);
         this.chats[uid] = setSuggestionStatus(this.chat(uid), itemId, 'accepted');
      },

      rejectSuggestion (uid: string, itemId: string) {
         this.chats[uid] = setSuggestionStatus(this.chat(uid), itemId, 'rejected');
      },

      addMention (uid: string, table: string) {
         const current = this.mentionsOf(uid);
         if (!current.includes(table)) this.mentions[uid] = [...current, table];
      },

      removeMention (uid: string, table: string) {
         this.mentions[uid] = this.mentionsOf(uid).filter((t: string) => t !== table);
      },

      clear (uid: string) {
         this.chats[uid] = emptyChat();
         this.sessionAgents[uid] = null;
      },

      toggleChip (uid: string, chip: AiContextChipId) {
         const chips = this.chipsOf(uid);
         this.chips[uid] = chips.includes(chip) ? chips.filter((c: AiContextChipId) => c !== chip) : ALL_CHIPS.filter(c => c === chip || chips.includes(c));
      },

      /** Called when the workspace schema changes: tells the user the context of the chat changed */
      noteSchema (uid: string, schema: string | null) {
         const known = uid in this.schemas;
         const previous = this.schemas[uid];
         this.schemas[uid] = schema;
         if (known && previous !== schema && this.chat(uid).items.length)
            this.chats[uid] = addNotice(this.chat(uid), 'context-changed', schema ?? '');
      }
   }
});
