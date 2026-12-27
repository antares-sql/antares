/** Every type of the catalogs has a conversion to every engine: a type added without one fails here */
import customizations from 'common/customizations';
import { resolveCustomizations } from 'common/customizations/resolve';
import { ClientCode } from 'common/interfaces/antares';
import { ColumnFacts, ModelSchema } from 'common/interfaces/conversion';
import { columnModel, SourceField, sourceTypes } from 'common/libs/conversion/columnModel';
import { convertSchema, neededChecks, parseType } from 'common/libs/conversion/convertSchema';
import { describe, expect, it } from 'vitest';

const engines = Object.keys(customizations) as ClientCode[];
const versions: Partial<Record<ClientCode, string>> = { firebird: '5.0.1', mysql: '8.4.0' };

/** Fields as the clients give them, with sizes where the type has them */
const fieldsOf = (client: ClientCode): SourceField[] => customizations[client].dataTypes
   .flatMap(group => group.types)
   .filter(({ name }) => name !== 'UNKNOWN')
   .flatMap(({ name, length, scale, unsigned }) => {
      const field: SourceField = {
         name: name.toLowerCase(),
         type: name,
         nullable: true,
         ...(['ENUM', 'SET'].includes(name) ? { enumValues: '\'a\',\'it\'\'s\'' } : {}),
         ...(length && !['ENUM', 'SET'].includes(name) ? { charLength: 12, numLength: 12, numPrecision: 12, datePrecision: 3 } : {}),
         ...(scale ? { numScale: 2 } : {})
      };
      return unsigned && ['mysql', 'maria'].includes(client) ? [field, { ...field, name: `${field.name} unsigned`, unsigned: true }] : [field];
   });

const schemaOf = (client: ClientCode, fields: SourceField[]): ModelSchema => ({
   client,
   name: 's',
   skippedObjects: [],
   tables: [{ name: 't', columns: fields.map(field => columnModel(client, field)), indexes: [], skippedIndexes: [], foreigns: [], checks: [] }]
});

/** What a conversion gives, one line for a column */
const summary = (source: ClientCode, target: ClientCode) => {
   const schema = schemaOf(source, fieldsOf(source));
   const facts: ColumnFacts = { outside: 0, maxAbs: '12345.67', scale: 2, length: 40, invalid: 0, mixed: 0 };
   const checks = neededChecks(schema, { client: target, version: { number: versions[target] } });
   const { tables: [table], differences } = convertSchema(schema, { client: target, version: { number: versions[target] } }, {
      t: Object.fromEntries(Object.keys(checks.t ?? {}).map(column => [column, facts]))
   });
   return table.columns.map((column, i) => {
      const changes = differences.filter(item => item.column === column.source).map(({ code, level }) => `${level}: ${code}`);
      return `${schema.tables[0].columns[i].type} -> ${column.type}${changes.length ? ` (${changes.join(', ')})` : ''}`;
   });
};

describe('type conversion', () => {
   it.each(engines)('%s: every type of the app has a description', client => {
      const missing = fieldsOf(client).map(({ type }) => type.toUpperCase()).filter(type => !sourceTypes[client][type] && !/\[\]$/.test(type));
      expect(missing).toEqual([]);
   });

   for (const source of engines.filter(client => client !== 'maria')) {
      for (const target of engines.filter(client => client !== 'maria' && !customizations[source].copyTo.includes(client))) {
         it(`${source} to ${target}`, () => {
            expect(summary(source, target)).toMatchSnapshot();
         });
      }
   }

   it.each(engines)('%s: the types it proposes are types it knows', target => {
      for (const source of engines.filter(client => !customizations[client].copyTo.includes(target))) {
         const schema = schemaOf(source, fieldsOf(source));
         const { tables: [table] } = convertSchema(schema, { client: target, version: { number: versions[target] } });
         for (const column of table.columns) {
            const known = parseType(target, column.type).kind;
            // 0 and 1 of MySQL, texts with a check, JSON in a text: the same values
            expect([column.kind, column.kind === 'enum' ? 'text' : column.kind], `${source} ${column.source}: ${column.type}`).toContain(known);
         }
      }
   });

   it('follows the version of the server', () => {
      const schema = schemaOf('pg', [
         { name: 'n', type: 'NUMERIC', numPrecision: 30, numScale: 2 },
         { name: 'at', type: 'TIMESTAMP WITH TIME ZONE' }
      ]);
      const typesOf = (number: string) => convertSchema(schema, { client: 'firebird', version: { number } }, { t: { n: { maxAbs: '1234567890123456789012345678.91' } } }).tables[0].columns.map(({ type }) => type);
      expect(typesOf('3.0.12')).toEqual(['VARCHAR(255)', 'TIMESTAMP']);
      expect(typesOf('5.0.1')).toEqual(['DECIMAL(30,2)', 'TIMESTAMP WITH TIME ZONE']);
   });

   it('has the rules to receive schemas for every engine', () => {
      expect(engines.filter(client => !resolveCustomizations(client).conversion)).toEqual([]);
   });
});
