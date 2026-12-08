import { AiContextChipId, AiPromptBlock } from 'common/interfaces/ai';

/** Characters of the active tab sent as context */
export const TAB_CONTEXT_MAX = 50000;
const TRUNCATED_MARK = '\n-- [truncated by Antares]';

export interface PromptContextInput {
   text: string;
   connectionUid: string;
   connectionName: string;
   engine: string;
   version: string;
   schema: string | null;
   tab: { uid: string; name: string; content: string } | null;
   /** Chips still attached (the user can remove them) */
   chips: AiContextChipId[];
   /** Tables mentioned with @ (schema.table) */
   tables?: string[];
}

/**
 * Blocks of a prompt: the context line, the active query tab as a document, then the user's text.
 * Only these fields are ever sent: no credentials can reach the agent from here.
 */
export function buildPromptBlocks (input: PromptContextInput): AiPromptBlock[] {
   const blocks: AiPromptBlock[] = [];
   const has = (chip: AiContextChipId) => input.chips.includes(chip);

   const context: string[] = [];
   if (has('connection')) context.push(`${input.engine} ${input.version}`.trim(), `connection "${input.connectionName}"`);
   if (has('schema') && input.schema) context.push(`schema "${input.schema}"`);
   if (context.length) blocks.push({ type: 'text', text: `Context: ${context.join(' · ')}` });

   if (has('tab') && input.tab && input.tab.content.trim()) {
      const { content } = input.tab;
      blocks.push({
         type: 'resource',
         uri: `antares://conn/${input.connectionUid}/tab/${input.tab.uid}`,
         mimeType: 'text/x-sql',
         title: input.tab.name,
         text: content.length > TAB_CONTEXT_MAX ? content.slice(0, TAB_CONTEXT_MAX) + TRUNCATED_MARK : content
      });
   }

   if (input.tables?.length)
      blocks.push({ type: 'text', text: `Tables mentioned by the user: ${input.tables.join(', ')} (read them with describe_table).` });

   blocks.push({ type: 'text', text: input.text });
   return blocks;
}
