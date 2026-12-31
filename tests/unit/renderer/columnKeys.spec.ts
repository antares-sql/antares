import { TableField } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { columnKeyLines, columnKeyTypes } from '@/libs/columnKeys';

const field = (values: Partial<TableField>) => ({ schema: 'public', ...values }) as TableField;
const foreign = { constraintName: 'fk_city', refSchema: 'public', refTable: 'city', refField: 'id' };
const indexes = [
   { name: 'ft', type: 'FULLTEXT', fields: ['a'] },
   { name: 'i1', type: 'INDEX', fields: ['a'] },
   { name: 'i2', type: 'INDEX', fields: ['b', 'a'] },
   { name: 'pk', type: 'PRIMARY', fields: ['a', 'b'] }
];

describe('keys of a column', () => {
   it('has each type once, the strongest first and the foreign keys last', () => {
      expect(columnKeyTypes(field({ indexes, foreigns: [foreign, foreign] }))).toEqual(['PRIMARY', 'INDEX', 'FULLTEXT', 'FOREIGN']);
   });

   it('has at least the key when the indexes are not known', () => {
      expect(columnKeyTypes(field({ key: 'uni', indexes: [], foreigns: [] }))).toEqual(['UNIQUE']);
      expect(columnKeyTypes(field({ key: 'pri' }))).toEqual(['PRIMARY']);
      expect(columnKeyTypes(field({}))).toEqual([]);
      expect(columnKeyLines(field({}))).toEqual([]);
   });

   it('tells every index with its columns', () => {
      expect(columnKeyLines(field({ indexes }))).toEqual(['PRIMARY KEY (a, b)', 'INDEX i1 (a)', 'INDEX i2 (b, a)', 'FULLTEXT ft (a)']);
      expect(columnKeyLines(field({ indexes: [{ name: 'i', type: 'INDEX', fields: ['a', null] }] }))).toEqual(['INDEX i (a, …)']);
   });

   it('tells what a foreign key refers to, with the schema only when it is another one', () => {
      expect(columnKeyLines(field({ foreigns: [foreign, { ...foreign, refSchema: 'geo' }] })))
         .toEqual(['FOREIGN KEY fk_city → city.id', 'FOREIGN KEY fk_city → geo.city.id']);
      expect(columnKeyLines(field({ foreigns: [{ ...foreign, constraintName: 0 as never }] }))).toEqual(['FOREIGN KEY → city.id']);
   });
});
