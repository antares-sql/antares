import type { ContentBlock } from '@agentclientprotocol/sdk';
import { AiPromptBlock } from 'common/interfaces/ai';

/** ACP content of a prompt: documents as embedded resources, or as text for agents that don't accept them */
export function toAcpPrompt (blocks: AiPromptBlock[], caps: { embeddedContext?: boolean }): ContentBlock[] {
   return blocks.flatMap((block): ContentBlock[] => {
      if (block.type === 'text') return [{ type: 'text', text: block.text }];
      if (block.type === 'resource') {
         return caps.embeddedContext
            ? [{ type: 'resource', resource: { uri: block.uri, mimeType: block.mimeType, text: block.text } }]
            : [{ type: 'text', text: `\`${block.title}\`:\n\`\`\`sql\n${block.text}\n\`\`\`` }];
      }
      return [];
   });
}
