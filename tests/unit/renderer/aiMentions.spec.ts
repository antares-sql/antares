import { describe, expect, it } from 'vitest';

import { mentionAt, tableSuggestions } from '../../../src/renderer/libs/ai/mentions';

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
});
