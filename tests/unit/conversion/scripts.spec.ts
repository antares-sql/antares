import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { ModelSchema } from 'common/interfaces/conversion';
import { convertSchema } from 'common/libs/conversion/convertSchema';
import { splitStatements } from 'common/libs/sqlScanner';
import { describe, expect, it } from 'vitest';

import { loadScriptEngine } from '../../../src/main/libs/db/EngineRegistry';

/** Two tables, numbered, one with a key to itself */
const schema = (client: ClientCode): ModelSchema => ({
   client,
   name: 'shop',
   skippedObjects: [],
   tables: ['customers', 'it\'s "odd"'].map((name, i) => ({
      name,
      comment: 'a comment',
      columns: [
         { name: 'id', kind: 'integer', type: 'INT', baseType: 'INT', bytes: 4, nullable: false, autoIncrement: true },
         { name: 'parent', kind: 'integer', type: 'INT', baseType: 'INT', bytes: 4, nullable: true },
         { name: 'note', kind: 'text', type: 'VARCHAR(20)', baseType: 'VARCHAR', length: 20, nullable: true }
      ],
      indexes: [{ name: 'PRIMARY', type: 'PRIMARY', columns: ['id'] }, { name: `ix_${i}`, type: 'INDEX', columns: ['parent'] }],
      skippedIndexes: [] as never[],
      foreigns: [{ name: `fk_${i}`, columns: ['parent'], refSchema: 'shop', refTable: i ? 'it\'s "odd"' : 'customers', refColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'CASCADE' }],
      checks: [] as never[]
   }))
});

describe.each(['mysql', 'maria', 'pg', 'sqlite', 'firebird', 'mssql', 'duckdb'] as ClientCode[])('script for %s', client => {
   it.each([false, true])('has the schema only where it can: created %s', async createsSchema => {
      const engine = await loadScriptEngine(client);
      const version = customizations[client].minSupportedVersion;
      const { tables } = convertSchema(schema(client === 'pg' ? 'mysql' : 'pg'), { client, version: { number: version } });
      const writer = engine.createSchemaWriter({
         client, dialect: engine.createDialect(client), schema: 'shop', isScript: true, rules: customizations[client].conversion, tables
      });
      const statements = (sql: string[]) => sql.map(statement => `${statement}${writer.terminator}`).join('');
      const sql = [
         writer.scriptStart(createsSchema),
         writer.scriptDrop(tables),
         ...tables.map(table => statements([writer.createTable(table), ...writer.comments(table)])),
         writer.scriptInsert(tables[0], ['(1, NULL, \'a;b^c\')', '(2, NULL, NULL)']),
         writer.scriptAfterRows(),
         ...tables.map(table => statements(writer.numbering(table, '2', () => true).map(({ sql }) => sql))),
         ...tables.map(table => statements(writer.createIndexes(table).map(({ sql }) => sql))),
         writer.scriptEnd()
      ].join('\n');

      if (client !== 'mssql') expect(sql.replace(/^(?:CREATE (?:SCHEMA|DATABASE)|USE|SELECT pg_catalog\.set_config).*$/gm, '')).not.toContain('shop');
      expect(splitStatements(sql, client, { final: true }).rest).toBe('');
      if (createsSchema) expect(sql).toMatchSnapshot();
   });
});
