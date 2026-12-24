import { AiContextChipId, AiPromptBlock } from 'common/interfaces/ai';
import { AgentPlan } from 'common/libs/explain/forAgent';

import type { AiChatItem } from './chatModel';

/** Characters of the active tab sent as context */
export const TAB_CONTEXT_MAX = 50000;
const TRUNCATED_MARK = '\n-- [truncated by Antares]';

export interface PromptContextInput {
   text: string;
   connectionUid: string;
   engine: string;
   version: string;
   schema: string | null;
   tab: { uid: string; name: string; content: string } | null;
   /** Chips still attached (the user can remove them) */
   chips: AiContextChipId[];
   /** Tables mentioned with @ (schema.table) */
   tables?: string[];
   /** Schemas mentioned with @ */
   schemas?: string[];
   /** Query tabs mentioned with @: sent like the active tab */
   tabs?: { uid: string; name: string; content: string }[];
   /** Earlier messages of the chat, for an agent session that has not seen them (see conversationTranscript) */
   history?: string;
   /** What the user asked about, given just before their text (e.g. the plan of a query, planPromptBlock) */
   context?: AiPromptBlock[];
}

/**
 * The plan of a query for "Ask the agent": the query (null for an EXPLAIN written in the tab, which is in the tab)
 * and the plan already filtered by planForAgent (values replaced by ?, no hidden tables).
 */
export function planPromptBlock (query: string | null, plan: AgentPlan): AiPromptBlock {
   const kind = plan.analyzed ? 'with the real timings (the query ran)' : 'estimated by the planner (the query did not run)';
   const sql = query ? `\n\nQuery:\n\`\`\`sql\n${query.length > TAB_CONTEXT_MAX ? query.slice(0, TAB_CONTEXT_MAX) + TRUNCATED_MARK : query}\n\`\`\`` : '';
   return { type: 'text', text: `Plan of a query shown to the user, ${kind}. Values in conditions are replaced by ?.${sql}\n\nPlan:\n\`\`\`json\n${JSON.stringify(plan, null, 1)}\n\`\`\`` };
}

/** Characters of earlier conversation given to a new agent session */
export const HISTORY_MAX = 20000;

/**
 * The chat so far as plain text, for an agent that did not take part in it (agent switched, session restarted):
 * user and agent messages, tool calls by name. The most recent part is kept within `maxChars`.
 */
export function conversationTranscript (items: AiChatItem[], maxChars = HISTORY_MAX): string {
   const lines = items.flatMap(item => {
      if (item.kind === 'user') return [`User: ${item.text}`];
      if (item.kind === 'agent') return [`Agent: ${item.text}`];
      if (item.kind === 'tool') return [`[tool ${item.antaresTool ?? item.title}]`];
      return [];
   });
   const kept: string[] = [];
   let length = 0;
   for (let i = lines.length - 1; i >= 0; i--) {
      const added = lines[i].length + (kept.length ? 1 : 0);
      if (length + added > maxChars) break;
      kept.unshift(lines[i]);
      length += added;
   }
   return kept.join('\n');
}

/**
 * Blocks of a prompt: the context line, the active query tab as a document, then the user's text.
 * Only these fields are ever sent: no credentials can reach the agent from here.
 */
export function buildPromptBlocks (input: PromptContextInput): AiPromptBlock[] {
   const blocks: AiPromptBlock[] = [];
   if (input.history)
      blocks.push({ type: 'text', text: `Earlier in this chat (with another agent or an earlier session, for context only):\n${input.history}` });
   const has = (chip: AiContextChipId) => input.chips.includes(chip);

   // The engine is always given (the SQL dialect depends on it); the session is bound to the connection already
   const context: string[] = [`${input.engine} ${input.version}`.trim()].filter(Boolean);
   if (has('schema') && input.schema) context.push(`schema "${input.schema}"`);
   if (context.length) blocks.push({ type: 'text', text: `Context: ${context.join(' · ')}` });

   const tabBlock = (tab: { uid: string; name: string; content: string }): AiPromptBlock => ({
      type: 'resource',
      uri: `antares://conn/${input.connectionUid}/tab/${tab.uid}`,
      mimeType: 'text/x-sql',
      title: tab.name,
      text: tab.content.length > TAB_CONTEXT_MAX ? tab.content.slice(0, TAB_CONTEXT_MAX) + TRUNCATED_MARK : tab.content
   });
   const activeTab = has('tab') && input.tab && input.tab.content.trim() ? input.tab : null;
   if (activeTab) blocks.push(tabBlock(activeTab));
   for (const tab of input.tabs ?? []) {
      if (tab.uid === activeTab?.uid) continue;
      blocks.push(tab.content.trim()
         ? tabBlock(tab)
         : { type: 'text', text: `Query tab "${tab.name}" mentioned by the user is empty.` });
   }

   if (input.tables?.length)
      blocks.push({ type: 'text', text: `Tables mentioned by the user: ${input.tables.join(', ')} (read them with describe_table).` });
   if (input.schemas?.length)
      blocks.push({ type: 'text', text: `Schemas mentioned by the user: ${input.schemas.join(', ')} (list their tables with search_tables and the schema argument).` });

   blocks.push(...input.context ?? []);
   blocks.push({ type: 'text', text: input.text });
   return blocks;
}
