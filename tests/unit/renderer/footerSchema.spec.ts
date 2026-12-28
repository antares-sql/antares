import { describe, expect, it } from 'vitest';

import { footerSchema } from '@/libs/footerSchema';
import type { Workspace } from '@/stores/workspaces';

const workspace = (selectedTab: string) => ({
   selectedTab,
   breadcrumbs: { schema: 'explorer' },
   tabs: [
      { uid: 'data', type: 'data', schema: 'pagila' },
      { uid: 'props', type: 'table-props', schema: 'chinook' },
      { uid: 'query', type: 'query', schema: 'pagila' },
      { uid: 'noSchema', type: 'query', schema: null },
      { uid: 'diff', type: 'schema-diff', schema: 'pagila' }
   ]
} as unknown as Workspace);

describe('footerSchema', () => {
   it('is the one of the tab in use, whatever is selected in the explorer', () => {
      expect(footerSchema(workspace('data'))).toBe('pagila');
      expect(footerSchema(workspace('props'))).toBe('chinook');
      expect(footerSchema(workspace('query'))).toBe('pagila');
   });

   it('is empty for a query without a schema', () => {
      expect(footerSchema(workspace('noSchema'))).toBeNull();
   });

   it('is empty for a comparison, that has two', () => {
      expect(footerSchema(workspace('diff'))).toBeNull();
   });

   it('is the one selected in the explorer when no tab is open', () => {
      expect(footerSchema(workspace('0'))).toBe('explorer');
   });

   it('is empty without a workspace', () => {
      expect(footerSchema(undefined)).toBeNull();
   });
});
