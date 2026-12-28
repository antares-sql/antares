/** Destination of an SQL file: the schemas offered, the one proposed and the checks before the import starts */
import { describe, expect, it } from 'vitest';

import { FILE_SCHEMAS, importDestination, initialImportSchema, isNewSchemaTaken, NEW_SCHEMA, proposedTarget, schemaTablesCount, targetSchemas } from '../../../src/renderer/libs/importTarget';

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

describe('import target of a file with its schema', () => {
   const file = (choice: string, ...schemas: string[]) => ({ choice, schemas, databases: [] }) as never;
   const creating = (choice: string, ...schemas: string[]) => ({ choice, schemas, databases: [], creates: schemas }) as never;

   it('proposes the one of the file, but never from another schema', () => {
      for (const choice of ['replaceable', 'fixed']) {
         expect(proposedTarget(structure, file(choice, 'shop'))).toBe(FILE_SCHEMAS);
         expect(proposedTarget(structure, file(choice, 'shop'), 'shop')).toBe(FILE_SCHEMAS);
         expect(proposedTarget(structure, file(choice, 'shop'), 'public', 'public')).toBe('');
      }
      expect(proposedTarget(structure, file('fixed', 'shop', 'public'), 'shop')).toBe('');
   });

   it('proposes the schema that the file creates, also from another one: there is nothing to overwrite', () => {
      for (const choice of ['replaceable', 'fixed'] as const) {
         expect(proposedTarget(structure, creating(choice, 'pagila'), 'public', 'public')).toBe(FILE_SCHEMAS);
         // Already there, or not made by the file: to be chosen
         expect(proposedTarget(structure, creating(choice, 'shop'), 'public', 'public')).toBe('');
         expect(proposedTarget(structure, file(choice, 'pagila'), 'public', 'public')).toBe('');
      }
      expect(proposedTarget(structure, creating('fixed', 'pagila', 'shop'), 'public')).toBe('');
   });

   it('keeps the choice of the user when the new file can go anywhere', () => {
      expect(proposedTarget(structure, file('any'), 'shop')).toBe('shop');
      expect(proposedTarget(structure, file('any'), 'shop', NEW_SCHEMA)).toBe(NEW_SCHEMA);
      expect(proposedTarget(structure, file('any'), undefined, FILE_SCHEMAS)).toBe('');
      expect(proposedTarget(structure, file('partial', 'shop'), 'public')).toBe('public');
   });

   it('tells the importer what to do with the schemas of the file', () => {
      expect(importDestination(structure, true, 'public', 'public', file('replaceable', 'shop')))
         .toEqual({ destination: 'schema', schema: 'public', skipSchemas: ['shop'], writtenSchemas: [] });
      expect(importDestination(structure, true, 'public', 'public', file('partial', 'shop')))
         .toEqual({ destination: 'schema', schema: 'public', skipSchemas: [], writtenSchemas: ['shop'] });
      expect(importDestination(structure, true, FILE_SCHEMAS, FILE_SCHEMAS, file('fixed', 'shop')))
         .toEqual({ destination: 'file', schema: 'shop', skipSchemas: [], writtenSchemas: ['shop'] });
      // Still to create, or more than one: no current schema
      expect(importDestination(structure, true, FILE_SCHEMAS, FILE_SCHEMAS, file('fixed', 'missing')).schema).toBe('');
      expect(importDestination(structure, true, FILE_SCHEMAS, FILE_SCHEMAS, file('fixed', 'shop', 'public')).schema).toBe('');
      expect(importDestination(structure, false, 'main', 'main', null)).toEqual({ destination: 'file', schema: 'main', skipSchemas: [], writtenSchemas: ['main'] });
   });
});
