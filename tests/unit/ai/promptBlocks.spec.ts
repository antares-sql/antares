import { describe, expect, it } from 'vitest';

import { AiPromptBlock } from '../../../src/common/interfaces/ai';
import { toAcpPrompt } from '../../../src/main/libs/ai/acp/promptBlocks';

const blocks: AiPromptBlock[] = [
   { type: 'text', text: 'Context: pg' },
   { type: 'resource', uri: 'antares://conn/c1/tab/t1', mimeType: 'text/x-sql', title: 'Query #1', text: 'SELECT 1;' },
   { type: 'text', text: 'Explain it' }
];

describe('ACP prompt blocks', () => {
   it('keeps resources when supported', () => {
      expect(toAcpPrompt(blocks, { embeddedContext: true })[1]).toEqual({
         type: 'resource',
         resource: { uri: 'antares://conn/c1/tab/t1', mimeType: 'text/x-sql', text: 'SELECT 1;' }
      });
   });

   it('falls back to text', () => {
      expect(toAcpPrompt(blocks, { embeddedContext: false })[1]).toEqual({
         type: 'text',
         text: 'Query tab `Query #1` (tabId: t1):\n```sql\nSELECT 1;\n```'
      });
   });

   it('passes text blocks through', () => {
      expect(toAcpPrompt(blocks, {})[0]).toEqual({ type: 'text', text: 'Context: pg' });
   });

   it('drops unknown block types', () => {
      expect(toAcpPrompt([{ type: 'image', data: 'x' } as never], {})).toEqual([]);
   });
});
