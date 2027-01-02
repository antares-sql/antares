import { describe, expect, it } from 'vitest';

import { enUS } from '@/i18n/en-US';
import { hasIcon } from '@/libs/icons';
import { iconOfElement, iconOfTable, tabLabel } from '@/libs/tabLabel';

const hasKey = (key: string) => !!key.split('.').reduce<any>((messages, part) => messages?.[part], enUS); // eslint-disable-line @typescript-eslint/no-explicit-any

describe('tabLabel', () => {
   it('tables, temporary and external tables and views have their own icon', () => {
      const icons = [{ type: 'table' }, { type: 'table', temporary: 'DELETE ROWS' }, { type: 'table', externalFile: '/a' }, { type: 'view' }, { type: 'materializedView' }].map(iconOfTable);
      expect(icons).toEqual(['table', 'table+clock', 'table+arrow', 'view', 'view']);
      expect(icons.every(hasIcon)).toBe(true);
   });

   it('names query tabs after the AI title, the saved name, the content or "Query"', () => {
      expect(tabLabel({ type: 'query', index: 3 })).toMatchObject({ icon: 'code', name: 'Query', index: 3, isTemp: false });
      expect(tabLabel({ type: 'query', index: 3, content: 'SELECT  *\n  FROM actor' }).name).toBe('SELECT * FROM actor');
      expect(tabLabel({ type: 'query', index: 3, content: 'SELECT 1', elementName: 'Report' }).name).toBe('Report');
      expect(tabLabel({ type: 'query', index: 3, elementName: 'Report', ai: { title: 'Top films' } })).toMatchObject({ icon: 'chat+spark', name: 'Top films' });
      expect(tabLabel({ type: 'query', content: '   ' }).name).toBe('Query');
      expect(tabLabel({ type: 'query', content: 'x'.repeat(5000) }).name).toHaveLength(200);
   });

   it('shows no number on file and AI tabs', () => {
      expect(tabLabel({ type: 'query', index: 3, elementName: 'a.sql', filePath: '/a.sql' })).toMatchObject({ icon: 'file+code', index: undefined });
      expect(tabLabel({ type: 'query', index: 3, ai: { title: 'Top films' } }).index).toBeUndefined();
   });

   it('tells data, settings and new element tabs apart', () => {
      expect(tabLabel({ type: 'data', elementType: 'table', elementName: 'actor' })).toEqual({
         icon: 'table', name: 'actor', isTemp: false, prefixKey: 'general.data', typeKey: 'database.table'
      });
      expect(tabLabel({ type: 'temp-data', elementType: 'materializedView', elementName: 'mv' })).toMatchObject({ icon: 'view', isTemp: true });
      expect(tabLabel({ type: 'table-props', elementType: 'table', elementName: 'actor' })).toMatchObject({ icon: 'table+pencil', prefixKey: 'general.edit' });
      expect(tabLabel({ type: 'temp-routine-props', elementType: 'procedure', elementName: 'p' })).toMatchObject({ icon: 'routine+pencil', isTemp: true, typeKey: 'database.routine' });
      expect(tabLabel({ type: 'new-trigger-function', elementType: 'trigger-function' })).toMatchObject({
         icon: 'function+plus', nameKey: 'database.newTriggerFunction', typeKey: 'database.triggerFunction'
      });
      expect(tabLabel({ type: 'schema-diagram', elementType: 'schema', schema: 'public' })).toMatchObject({ icon: 'diagram', name: 'public' });
   });

   it('names a comparison after its schemas, only once if it is the same name', () => {
      const comparison = (source: string, target: string) => ({ source: { uid: 'a', schema: source }, target: { uid: 'b', schema: target } });
      const label = (compared?: ReturnType<typeof comparison>) => tabLabel({ type: 'schema-diff', elementType: 'schema', schema: 'shop', comparison: compared });
      expect(label()).toEqual({ icon: 'compare', name: 'shop', isTemp: false, typeKey: 'database.comparison.title' });
      expect(label(comparison('shop', 'shop')).name).toBe('shop');
      expect(label(comparison('shop', '')).name).toBe('shop');
      expect(label(comparison('shop', 'shop_old')).name).toBe('shop → shop_old');
      expect(hasIcon('compare')).toBe(true);
      expect(hasKey('database.comparison.title')).toBe(true);
   });

   it.each(['table', 'view', 'materialized-view', 'trigger', 'trigger-function', 'routine', 'function', 'scheduler', 'user-type', 'sequence'])(
      'has the texts of a new %s tab', elementType => {
         const { nameKey, prefixKey, typeKey } = tabLabel({ type: `new-${elementType}`, elementType });
         expect([nameKey, prefixKey, typeKey].filter(key => !hasKey(key))).toEqual([]);
      });

   it('every element has an icon for each action of its menu', () => {
      expect(iconOfElement('materializedView')).toBe('view');
      expect(iconOfElement('procedure')).toBe('routine');
      for (const type of ['table', 'view', 'materializedView', 'trigger', 'routine', 'function', 'triggerFunction', 'scheduler', 'userType', 'sequence']) {
         for (const badge of ['plus', 'pencil', 'minus'])
            expect(hasIcon(`${iconOfElement(type)}+${badge}`), `${type}+${badge}`).toBe(true);
      }
   });

   it('a routine with the name of others shows its types', () => {
      const name = (overload?: string) => tabLabel({ type: 'function-props', elementType: 'function', elementName: 'f', overload }).name;
      expect([name(), name(''), name('integer, text')]).toEqual(['f', 'f()', 'f(integer, text)']);
   });
});
