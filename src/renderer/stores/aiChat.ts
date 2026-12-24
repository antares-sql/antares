import { AiAgentConfig, AiContextChipId, AiModelOption, AiModelState, AiPromptBlock } from 'common/interfaces/ai';
import { uidGen } from 'common/libs/uidGen';
import { defineStore } from 'pinia';

import { agentIcon } from '@/libs/ai/agentSettings';
import { chatDeps } from '@/libs/ai/chatDeps';
import { AiSavedChat, chatTitle, restoreItems, savedItems, upsertSavedChat } from '@/libs/ai/chatHistory';
import { addAccessRequest, addNotice, AiAuthor, AiChatItem, AiChatState, applyEvent, emptyChat, endTurn, setAccessStatus, startTurn } from '@/libs/ai/chatModel';
import { AiMention } from '@/libs/ai/mentions';
import { buildPromptBlocks, conversationTranscript } from '@/libs/ai/promptContext';

const ALL_CHIPS: AiContextChipId[] = ['schema', 'tab'];
/** Longest announcement of an answer for screen readers */
const ANNOUNCE_MAX = 500;

type AccessAnswer = (granted: boolean) => void;
/** Answers awaited by request_tab_access, by chat item id */
const accessAnswers: Map<string, AccessAnswer> = new Map();
let accessSeq = 0;
/** Agent of the last message sent from each workspace: the author of the answers (the selected agent may change meanwhile) */
const turnAgents: Map<string, AiAgentConfig> = new Map();

/** The store instance listening to session events (one per Pinia instance: tests create several) */
let subscribed: { store: unknown; unsubscribe: () => void } | null = null;

/** Chat of the AI session of each workspace */
export const useAiChatStore = defineStore('aiChat', {
   state: () => ({
      chats: {} as Record<string, AiChatState>,
      chips: {} as Record<string, AiContextChipId[]>,
      /** Tables and schemas mentioned with @ for the next message */
      mentions: {} as Record<string, AiMention[]>,
      /** Agent of the live session of each workspace that has seen the whole chat (null = no such session) */
      sessionAgents: {} as Record<string, string | null>,
      /** Tabs the agent read or wrote in the running turn of each workspace (working animation) */
      working: {} as Record<string, string[]>,
      /** Last schema seen by each chat, to notice context changes */
      schemas: {} as Record<string, string | null>,
      /** Models each agent offers, by agent id (from its sessions, or from the Ollama server) */
      models: {} as Record<string, AiModelState>,
      /** Saved chat shown in each workspace (null = a new chat, saved at the end of its first turn) */
      chatIds: {} as Record<string, string | null>,
      /** Saved chats of every connection, most recent first */
      saved: (chatDeps.loadChats?.() ?? []) as AiSavedChat[]
   }),
   getters: {
      chat: state => (uid: string): AiChatState => state.chats[uid] ?? emptyChat(),
      chipsOf: state => (uid: string): AiContextChipId[] => state.chips[uid] ?? ALL_CHIPS,
      mentionsOf: state => (uid: string): AiMention[] => state.mentions[uid] ?? [],
      isWorking: state => (uid: string, tabUid: string): boolean => (state.working[uid] ?? []).includes(tabUid),
      modelsOf: state => (agentId: string): AiModelState | null => state.models[agentId] ?? null,
      savedChats: state => (connectionUid: string): AiSavedChat[] => state.saved.filter(c => c.connectionUid === connectionUid),
      currentChatId: state => (uid: string): string | null => state.chatIds[uid] ?? null
   },
   actions: {
      /** Events of every session reach the chat of their workspace */
      subscribe () {
         if (subscribed?.store === this) return;
         subscribed?.unsubscribe();
         subscribed = {
            store: this,
            unsubscribe: chatDeps.onEvent(event => {
               if (event.kind === 'models') {
                  if (event.agentId && event.models) this.setModels(event.agentId, event.models);
                  return;
               }
               this.chats[event.workspaceUid] = applyEvent({ ...this.chat(event.workspaceUid), author: this.authorOf(event.workspaceUid) }, event);
               if (event.kind === 'ended') this.sessionAgents[event.workspaceUid] = null;
               if (event.kind !== 'update') this.endWorking(event.workspaceUid);
            })
         };
      },

      /** Icon and model of the agent answering in a workspace; the model as the selector shows it (requested, else the session's) */
      authorOf (uid: string): AiAuthor | undefined {
         const agent = turnAgents.get(uid) ?? chatDeps.agent();
         if (!agent) return undefined;
         const models = this.models[agent.id];
         const model = agent.model || models?.current;
         const name = models?.options.find((o: AiModelOption) => o.id === model)?.name || model;
         return name ? { icon: agentIcon(agent), model: name } : { icon: agentIcon(agent) };
      },

      setModels (agentId: string, models: AiModelState) {
         this.models[agentId] = models;
      },

      /** `about`: what the message is about, given to the agent before the text (not shown in the chat) */
      async send (uid: string, text: string, about: AiPromptBlock[] = []) {
         const agent = chatDeps.agent();
         const context = chatDeps.workspaceContext(uid);
         if (!agent || !context || !text.trim() || this.chat(uid).busy) return;

         this.subscribe();
         const chips = this.chipsOf(uid);
         // A session that did not see the chat (other agent, restarted) gets it as context
         const earlier = this.chat(uid).items;
         const history = earlier.length && this.sessionAgents[uid] !== agent.id ? conversationTranscript(earlier) : '';
         this.chats[uid] = startTurn(this.chat(uid), { text, chips });
         turnAgents.set(uid, agent);
         this.schemas[uid] = context.schema;

         const prompt = buildPromptBlocks({
            text,
            connectionUid: uid,
            engine: context.engine,
            version: context.version,
            schema: context.schema,
            tab: context.tab,
            chips,
            tables: this.mentionsOf(uid).filter((m: AiMention) => m.kind === 'table').map((m: AiMention) => m.id),
            schemas: this.mentionsOf(uid).filter((m: AiMention) => m.kind === 'schema').map((m: AiMention) => m.id),
            tabs: this.mentionsOf(uid)
               .filter((m: AiMention) => m.kind === 'tab')
               .map((m: AiMention) => context.queryTabs?.find(t => t.uid === m.id))
               .filter(Boolean),
            history,
            context: about
         });
         this.mentions[uid] = [];

         const { status, response } = await chatDeps.prompt({ workspaceUid: uid, agent, connection: context.connection, schema: context.schema, prompt });

         this.endWorking(uid);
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
         this.persist(uid);
      },

      /** Saves the chat of a workspace (end of each turn), if the history is on */
      persist (uid: string) {
         const items = this.chat(uid).items;
         if (!chatDeps.saveHistory() || !items.some((i: AiChatItem) => i.kind === 'user')) return;

         const now = Date.now();
         const id = this.chatIds[uid] ?? uidGen('C');
         const existing = this.saved.find((c: AiSavedChat) => c.id === id);
         const agent = chatDeps.agent();
         this.chatIds[uid] = id;
         this.saved = upsertSavedChat(this.saved, {
            id,
            connectionUid: uid,
            agentId: agent?.id ?? existing?.agentId ?? '',
            agentName: agent?.name ?? existing?.agentName ?? '',
            title: existing?.title || chatTitle(items),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
            items: savedItems(items)
         });
         this.storeSaved();
      },

      storeSaved () {
         chatDeps.storeChats(JSON.parse(JSON.stringify(this.saved)));
      },

      /** Reopens a saved chat: a new agent session gets the conversation as context at the next message */
      openSaved (uid: string, id: string) {
         const saved = this.saved.find((c: AiSavedChat) => c.id === id);
         if (!saved || this.chat(uid).busy) return;
         this.chats[uid] = { items: restoreItems(saved.items), busy: false };
         this.chatIds[uid] = id;
         this.sessionAgents[uid] = null;
         chatDeps.stop(uid).catch((): void => undefined);
      },

      /** Deletes a saved chat; a workspace showing it keeps the chat, as a new one */
      deleteSaved (id: string) {
         this.saved = this.saved.filter((c: AiSavedChat) => c.id !== id);
         for (const uid of Object.keys(this.chatIds))
            if (this.chatIds[uid] === id) this.chatIds[uid] = null;
         this.storeSaved();
      },

      /** Deleted connection: its saved chats and the chat state of its workspace go away */
      forgetConnection (uid: string) {
         for (const map of [this.chats, this.chips, this.mentions, this.sessionAgents, this.working, this.schemas, this.chatIds])
            delete map[uid];
         turnAgents.delete(uid);

         if (!this.saved.some((c: AiSavedChat) => c.connectionUid === uid)) return;
         this.saved = this.saved.filter((c: AiSavedChat) => c.connectionUid !== uid);
         this.storeSaved();
      },

      clearSaved () {
         this.saved = [];
         this.chatIds = {};
         this.storeSaved();
      },

      async stop (uid: string) {
         await chatDeps.cancel(uid);
      },

      /**
       * Kills the agent: the next prompt starts a new session (the chat stays).
       * From an error of the chat (errorId): the error goes away and a message the agent never answered is sent again
       */
      async restart (uid: string, errorId?: string) {
         await chatDeps.stop(uid);
         this.sessionAgents[uid] = null;
         if (!errorId) {
            this.chats[uid] = { ...this.chat(uid), busy: false };
            return;
         }

         const items = this.chat(uid).items.filter((i: AiChatItem) => i.id !== errorId);
         const lastUser = items.map((i: AiChatItem) => i.kind).lastIndexOf('user');
         const user = items[lastUser];
         const unanswered = user?.kind === 'user' && !items.slice(lastUser + 1).some((i: AiChatItem) => i.kind === 'agent');
         this.chats[uid] = { ...this.chat(uid), items: unanswered ? items.slice(0, lastUser) : items, busy: false };
         if (unanswered && user.kind === 'user') await this.send(uid, user.text);
      },

      /** request_tab_access: asks in the chat, resolves with the user's answer (denied if the chat is cleared) */
      requestAccess (uid: string, request: { tabUid: string; tabName: string; reason: string }): Promise<boolean> {
         const id = `access-${++accessSeq}`;
         this.chats[uid] = addAccessRequest(this.chat(uid), { id, ...request });
         return new Promise(resolve => accessAnswers.set(id, resolve));
      },

      answerAccess (uid: string, itemId: string, granted: boolean) {
         const resolve = accessAnswers.get(itemId);
         if (!resolve) return;
         accessAnswers.delete(itemId);
         this.chats[uid] = setAccessStatus(this.chat(uid), itemId, granted ? 'granted' : 'denied');
         resolve(granted);
      },

      /** The agent read or wrote a tab during the running turn */
      markWorking (uid: string, tabUid: string) {
         if (!this.chat(uid).busy) return;
         const current = this.working[uid] ?? [];
         if (current.includes(tabUid)) return;
         this.working[uid] = [...current, tabUid];
         chatDeps.announceWorking?.(uid, tabUid);
      },

      endWorking (uid: string) {
         this.working[uid] = [];
      },

      addMention (uid: string, mention: AiMention) {
         const current = this.mentionsOf(uid);
         if (!current.some((m: AiMention) => m.kind === mention.kind && m.id === mention.id)) this.mentions[uid] = [...current, mention];
      },

      removeMention (uid: string, id: string) {
         this.mentions[uid] = this.mentionsOf(uid).filter((m: AiMention) => m.id !== id);
      },

      /** New chat: the agent session ends too, so the next prompt starts without the old conversation */
      clear (uid: string) {
         this.chats[uid] = emptyChat();
         this.chatIds[uid] = null;
         this.sessionAgents[uid] = null;
         chatDeps.stop(uid).catch((): void => undefined);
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
