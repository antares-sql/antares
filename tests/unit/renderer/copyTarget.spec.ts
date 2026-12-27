import { describe, expect, it } from 'vitest';

import { copyConnections, proposedSchema, withStructure } from '../../../src/renderer/libs/copyTarget';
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
