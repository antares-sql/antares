import customizations from 'common/customizations';
import { describe, expect, it } from 'vitest';

import { copyConnections, isNameOfSchema, newFileName, newFileOptions, proposedSchema, withStructure } from '../../../src/renderer/libs/copyTarget';
import { NEW_SCHEMA } from '../../../src/renderer/libs/importTarget';

const connection = (uid: string, client: string, readonly = false) => ({ uid, client, readonly }) as Parameters<typeof copyConnections>[1];

describe('destination of a copy', () => {
   it('the usable connections first, the others with the reason', () => {
      const source = connection('z', 'mysql');
      const list = copyConnections([connection('pg', 'pg'), connection('ro', 'mysql', true), source, connection('b', 'maria')], source, uid => uid);
      expect(list.map(({ value, obstacle }) => [value, obstacle])).toEqual([['b', undefined], ['pg', undefined], ['z', undefined], ['ro', 'readOnly']]);
   });

   it('a database without schemas can\'t be copied on itself', () => {
      const source = connection('a', 'sqlite');
      expect(copyConnections([source], source, uid => uid)[0].obstacle).toBe('isSource');
   });

   it('proposes the schema with the same name, or a new one', () => {
      expect(proposedSchema(['shop', 'x'], 'shop', false)).toEqual({ selected: 'shop', name: 'shop_copy' });
      expect(proposedSchema(['x'], 'shop', false)).toEqual({ selected: NEW_SCHEMA, name: 'shop' });
      expect(proposedSchema(['shop', 'shop_copy'], 'shop', true)).toEqual({ selected: NEW_SCHEMA, name: 'shop_copy_2' });
   });

   it('a new database file can be the destination of any engine', () => {
      for (const source of Object.values(customizations).filter(({ copyTo }) => copyTo?.length))
         expect(newFileOptions(source, engine => `New ${engine}`).map(({ label, newFile }) => [label, newFile])).toEqual([['New SQLite', 'sqlite'], ['New DuckDB', 'duckdb']]);
   });

   it('proposes a file that is not there, with a name every system accepts', () => {
      const none = () => false;
      const from = { customizations: customizations.pg, schema: 'shop', connection: 'Local' };
      expect(newFileName('sqlite', { ...from, schema: 'shop' }, none)).toBe('shop.db');
      expect(newFileName('sqlite', { ...from, schema: 'main', connection: 'chinook.db' }, none)).toBe('chinook.db');
      expect(newFileName('duckdb', { ...from, schema: 'public', connection: 'Production' }, none)).toBe('Production.duckdb');
      expect(newFileName('duckdb', { ...from, schema: 'samples.fdb' }, none)).toBe('samples.duckdb');
      expect(newFileName('sqlite', { ...from, schema: 'a/b: "c"?.' }, none)).toBe('a_b_ _c_.db');
      expect(newFileName('sqlite', { ...from, schema: ':' }, none)).toBe('_.db');
      expect(newFileName('sqlite', { ...from, schema: '' }, none)).toBe('database.db');
      expect(newFileName('sqlite', { ...from, schema: 'shop' }, name => ['shop.db', 'shop_2.db'].includes(name))).toBe('shop_3.db');
   });

   it('a DuckDB file never has the name of its schema', () => {
      const none = () => false;
      const from = { customizations: customizations.duckdb, schema: 'Shop', connection: 'Local' };
      expect(newFileName('duckdb', from, none)).toBe('Local.duckdb');
      expect(newFileName('duckdb', { ...from, connection: 'shop.duckdb' }, none)).toBe('shop_2.duckdb');
      expect(newFileName('duckdb', { customizations: customizations.mysql, schema: 'main', connection: 'main' }, none)).toBe('main_2.duckdb');
      expect(newFileName('sqlite', from, none)).toBe('Shop.db');
      expect(isNameOfSchema(customizations.mysql, 'duckdb', 'shop', 'shop.duckdb')).toBe(false);
      expect(isNameOfSchema(customizations.duckdb, 'duckdb', 'shop', 'SHOP.db')).toBe(true);
   });

   it('rows are never copied without their table', () => {
      const item = { table: 't', includeStructure: false, includeContent: true, includeDropStatement: false };
      withStructure(item, 'includeContent');
      expect(item.includeStructure).toBe(true);
      item.includeStructure = false;
      withStructure(item, 'includeStructure');
      expect(item).toMatchObject({ includeStructure: false, includeContent: false });
   });

   it('in a converted file a table is dropped only to be created again', () => {
      const item = { table: 't', includeStructure: false, includeContent: false, includeDropStatement: true };
      withStructure(item, 'includeDropStatement', true);
      expect(item).toMatchObject({ includeStructure: true, includeContent: false, includeDropStatement: true });
      item.includeStructure = false;
      withStructure(item, 'includeStructure', true);
      expect(item).toMatchObject({ includeStructure: false, includeDropStatement: false });
   });
});
