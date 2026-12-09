import { describe, expect, it } from 'vitest';

import { mentionAt, mentionSuggestions, tableSuggestions } from '../../../src/renderer/libs/ai/mentions';

const tables = [
   { schema: 'shop', name: 'orders' },
   { schema: 'shop', name: 'order_items' },
   { schema: 'shop', name: 'customer_orders' },
   { schema: 'crm', name: 'orders_archive' },
   { schema: 'shop', name: 'users' }
];

describe('AI chat mentions', () => {
   it('finds @ at word start', () => {
      expect(mentionAt('show @ord', 9, '@')).toEqual({ start: 5, query: 'ord' });
      expect(mentionAt('@', 1, '@')).toEqual({ start: 0, query: '' });
   });

   it('ignores email addresses', () => {
      expect(mentionAt('mail user@exa', 13, '@')).toBeNull();
   });

   it('stops at whitespace', () => {
      expect(mentionAt('@orders and', 11, '@')).toBeNull();
   });

   it('slash only at the start', () => {
      expect(mentionAt('/he', 3, '/')).toEqual({ start: 0, query: 'he' });
      expect(mentionAt('a /he', 5, '/')).toBeNull();
   });

   it('prefix before substring, same schema first', () => {
      expect(tableSuggestions(tables, 'ord', 'shop').map(t => `${t.schema}.${t.name}`))
         .toEqual(['shop.order_items', 'shop.orders', 'crm.orders_archive', 'shop.customer_orders']);
   });

   it('limits results', () => {
      const many = Array.from({ length: 50 }, (_, i) => ({ schema: 's', name: `t${i}` }));
      expect(tableSuggestions(many, 't', 's')).toHaveLength(8);
   });

   it('schemas come before tables, at most three', () => {
      const schemas = ['shop', 'shipping', 'crm', 'sales', 'sys'];
      const found = mentionSuggestions(schemas, tables, 'sh', 'shop');
      expect(found.slice(0, 2)).toEqual([{ kind: 'schema', id: 'shop', name: 'shop' }, { kind: 'schema', id: 'shipping', name: 'shipping' }]);
      expect(mentionSuggestions(schemas, tables, 's', 'shop').filter(m => m.kind === 'schema')).toHaveLength(3);
   });

   it('tables keep their schema in the id', () => {
      const found = mentionSuggestions(['shop', 'crm'], tables, 'ord', 'shop');
      expect(found.every(m => m.kind === 'table')).toBe(true);
      expect(found[0]).toEqual({ kind: 'table', id: 'shop.order_items', name: 'order_items', schema: 'shop' });
      expect(found).toHaveLength(4);
   });

   it('eight suggestions at most', () => {
      const many = Array.from({ length: 50 }, (_, i) => ({ schema: 's1', name: `s${i}` }));
      expect(mentionSuggestions(['s1', 's2', 's3', 's4'], many, 's', 's1')).toHaveLength(8);
   });
});
