/**
 * Generated (computed) columns: read back by introspection with their expression and storage.
 * PostgreSQL has them from 12 (STORED) and 18 (VIRTUAL), Firebird only virtual (COMPUTED BY).
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { featuresVersion } from 'common/libs/versionUtils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_generated';

/** Expression without quotes, spaces and parentheses: engines store it in their own form */
const normalized = (expression: string) => expression.toLowerCase().replace(/[`"[\]\s()]/g, '');

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} generated columns`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let storages: string[] = [];

      const isFirebird = engine.name === 'firebird';
      const name = (n: string) => isFirebird ? n.toUpperCase() : n;
      const table = () => isFirebird
         ? `"${name(TABLE)}"`
         : `${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(TABLE)}`;

      /** Column definitions written by hand, per engine and storage */
      const definition = (column: string, expression: string, storage: string) => {
         if (isFirebird) return `${name(column)} COMPUTED BY (${expression.toUpperCase()})`;
         if (engine.name === 'mssql') return `${column} AS (${expression})${storage === 'STORED' ? ' PERSISTED' : ''}`;
         if (engine.name === 'pg') return `${column} int GENERATED ALWAYS AS (${expression}) ${storage}`;
         return `${column} INT AS (${expression}) ${storage}`;
      };

      const columns = async () => {
         const fields: { name: string; generated?: string; generatedStorage?: string; default: string }[] =
            await client.getTableColumns({ schema, table: name(TABLE) });
         return Object.fromEntries(fields.map(f => [f.name.toLowerCase(), f]));
      };

      beforeAll(async () => {
         client = await engine.connect();
         const version = await client.loadServerVersion();
         storages = resolveCustomizations(engine.name, featuresVersion(version)).generatedStorages ?? [];
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('reads the expression and the storage of generated columns', async ({ skip }) => {
         if (!storages.length) skip(); // PostgreSQL 11

         const generated = storages.map(storage => definition(`g_${storage.toLowerCase()}`, 'a * 2', storage));
         await client.raw(`CREATE TABLE ${table()} (${name('a')} INT, ${generated.join(', ')})`);

         const fields = await columns();
         expect(fields.a.generated).toBeUndefined();
         for (const storage of storages) {
            const field = fields[`g_${storage.toLowerCase()}`];
            expect(normalized(field.generated)).toBe('a*2');
            expect(field.generatedStorage).toBe(storage);
            expect(field.default ?? null).toBeNull();
         }
      });
   });
}
