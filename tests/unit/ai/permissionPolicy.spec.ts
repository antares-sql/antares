import { describe, expect, it } from 'vitest';

import { decidePermission } from '../../../src/main/libs/ai/acp/permissionPolicy';

const options = [
   { optionId: 'yes', name: 'Allow', kind: 'allow_once' as const },
   { optionId: 'always', name: 'Always', kind: 'allow_always' as const },
   { optionId: 'no', name: 'Reject', kind: 'reject_once' as const }
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const request = (toolCall: Record<string, unknown>, opts: any[] = options) => ({
   sessionId: 's',
   toolCall: { toolCallId: 't', ...toolCall },
   options: opts
});

describe('permission policy', () => {
   it('allows antares tool', () => {
      expect(decidePermission(request({ title: 'mcp__antares__describe_table', kind: 'read' })))
         .toEqual({ outcome: { outcome: 'selected', optionId: 'yes' } });
   });

   it('allows other title formats of antares tools', () => {
      // Claude: `antares: list_schemas`; Copilot: `antares-list_schemas` (observed with the real agents)
      for (const title of ['antares/search_tables', 'antares.list_schemas', 'antares: list_connections', 'antares-list_schemas', 'describe_table'])
         expect(decidePermission(request({ title })).outcome).toEqual({ outcome: 'selected', optionId: 'yes' });
   });

   it('rejects shell', () => {
      expect(decidePermission(request({ title: 'Bash', kind: 'execute' })))
         .toEqual({ outcome: { outcome: 'selected', optionId: 'no' } });
   });

   it('rejects antares-looking execute', () => {
      expect(decidePermission(request({ title: 'mcp__antares__describe_table', kind: 'execute' })).outcome)
         .toEqual({ outcome: 'selected', optionId: 'no' });
   });

   it('rejects unknown antares tools and other servers', () => {
      for (const title of ['mcp__antares__drop_everything', 'mcp__other__describe_table', 'Read file /etc/passwd'])
         expect(decidePermission(request({ title, kind: 'read' })).outcome).toEqual({ outcome: 'selected', optionId: 'no' });
   });

   it('cancels when no reject option', () => {
      expect(decidePermission(request({ title: 'Bash', kind: 'execute' }, [options[0]])))
         .toEqual({ outcome: { outcome: 'cancelled' } });
   });

   it('never picks allow_always', () => {
      expect(decidePermission(request({ title: 'describe_table' }, [options[1], options[2]])).outcome)
         .toEqual({ outcome: 'cancelled' });
   });
});
