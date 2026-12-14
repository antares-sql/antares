import { AiChatItem, nextId } from './chatModel';

/*
 * Saved AI chats (file `ai-chats.json`): the most recent ones, per connection, reopened from the chat panel.
 * Pure helpers: storage and settings are in the chat store.
 */

export const MAX_SAVED_CHATS = 50;
const TITLE_MAX = 60;
/** Tool outputs are evidence for the user, not data: the saved copy is cut */
const SAVED_OUTPUT_MAX = 4000;

export interface AiSavedChat {
   id: string;
   connectionUid: string;
   agentId: string;
   /** Shown in the list even after the agent is removed from the settings */
   agentName: string;
   title: string;
   createdAt: number;
   updatedAt: number;
   items: AiChatItem[];
}

/** First line of the first message */
export function chatTitle (items: AiChatItem[]): string {
   const first = items.find(i => i.kind === 'user');
   const line = first?.kind === 'user' ? first.text.trim().split('\n')[0].trim() : '';
   return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
}

/** The list with `chat` first (replacing its older copy), at most MAX_SAVED_CHATS; never mutates `list` */
export function upsertSavedChat (list: AiSavedChat[], chat: AiSavedChat): AiSavedChat[] {
   return [chat, ...list.filter(c => c.id !== chat.id)]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SAVED_CHATS);
}

/** Items as they are saved */
export const savedItems = (items: AiChatItem[]): AiChatItem[] => items.map(item =>
   item.kind === 'tool' && item.output.length > SAVED_OUTPUT_MAX
      ? { ...item, output: `${item.output.slice(0, SAVED_OUTPUT_MAX)}…` }
      : item);

/** Items of a reopened chat: new ids, nothing streaming or waiting (its session is gone) */
export const restoreItems = (items: AiChatItem[]): AiChatItem[] => items.map((item): AiChatItem => {
   const id = nextId();
   switch (item.kind) {
      case 'agent':
      case 'thought':
         return { ...item, id, done: true };
      case 'tool':
         return { ...item, id, status: item.status === 'pending' || item.status === 'in_progress' ? 'failed' : item.status };
      case 'access':
         return { ...item, id, status: item.status === 'open' ? 'denied' : item.status };
      default:
         return { ...item, id };
   }
});
