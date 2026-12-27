/** Destination of an SQL file: the schemas offered, the one proposed and the checks before the import starts */
import { describe, expect, it } from 'vitest';

import { initialImportSchema, isNewSchemaTaken, schemaTablesCount, targetSchemas } from '../../../src/renderer/libs/importTarget';

const table = (type: string) => ({ name: type, type });
const structure = [
   { name: 'public', tables: [table('table'), table('table'), table('view'), table('materializedView')] },
   { name: 'shop', tables: [] },
   { name: 'other.public', tables: [table('table')], attached: { name: 'other' } }
] as never;

describe('import target', () => {
   it('offers the schemas of the connected database only', () => {
      expect(targetSchemas(structure)).toEqual(['public', 'shop']);
   });

   it('proposes the schema the import was opened from, if it can be a destination', () => {
      expect(initialImportSchema(structure, true, 'shop')).toBe('shop');
      expect(initialImportSchema(structure, true, 'other.public')).toBe('');
      expect(initialImportSchema(structure, true, 'dropped')).toBe('');
      expect(initialImportSchema(structure, true)).toBe('');
   });

   it('always is the open database in the engines without schemas', () => {
      const file = [{ name: 'main', tables: [] }, { name: 'second', tables: [], attached: { name: 'second' } }] as never;
      expect(initialImportSchema(file, false)).toBe('main');
      expect(initialImportSchema(file, false, 'second')).toBe('main');
   });

   it('counts the tables, not the views', () => {
      expect(schemaTablesCount(structure, 'public')).toBe(2);
      expect(schemaTablesCount(structure, 'shop')).toBe(0);
      expect(schemaTablesCount(structure, 'missing')).toBe(0);
   });

   it('refuses the name of an existing schema', () => {
      expect(isNewSchemaTaken(structure, ' shop ')).toBe(true);
      expect(isNewSchemaTaken(structure, 'Shop')).toBe(false);
      expect(isNewSchemaTaken(structure, 'new')).toBe(false);
   });
});
