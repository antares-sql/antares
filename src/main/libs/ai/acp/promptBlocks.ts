import type { ContentBlock } from '@agentclientprotocol/sdk';
import { AiPromptBlock } from 'common/interfaces/ai';

/** Title of a document sent as text; a query tab also gets its id, for the tab tools */
function documentLabel (block: { uri: string; title: string }) {
   const tabId = /\/tab\/([^/]+)$/.exec(block.uri)?.[1];
   return tabId ? `Query tab \`${block.title}\` (tabId: ${decodeURIComponent(tabId)})` : `\`${block.title}\``;
}

/** ACP content of a prompt: documents as embedded resources, or as text for agents that don't accept them */
export function toAcpPrompt (blocks: AiPromptBlock[], caps: { embeddedContext?: boolean }): ContentBlock[] {
   return blocks.flatMap((block): ContentBlock[] => {
      if (block.type === 'text') return [{ type: 'text', text: block.text }];
      if (block.type === 'resource') {
         return caps.embeddedContext
            ? [{ type: 'resource', resource: { uri: block.uri, mimeType: block.mimeType, text: block.text } }]
            : [{ type: 'text', text: `${documentLabel(block)}:\n\`\`\`sql\n${block.text}\n\`\`\`` }];
      }
      return [];
   });
}
