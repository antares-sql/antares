/**
 * The expression suggested by the column default modal for each date/time type is accepted by the server,
 * through the DDL of the table designer, and fills the column.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { featuresVersion } from 'common/libs/versionUtils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expressionSuggestions } from '../../src/renderer/libs/columnDefault';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_current_defaults';
/** Types with no current value */
const WITHOUT_SUGGESTION = ['INTERVAL'];

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} suggested date/time defaults`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let features: ReturnType<typeof resolveCustomizations>;

      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const drop = () => client.raw(`DROP TABLE ${table()}`).catch((): null => null);

      const field = (props: Record<string, unknown>) => ({
         schema, table: TABLE, nullable: true, unsigned: false, zerofill: false, default: null as string, numScale: null as number, ...props
      });

      beforeAll(async () => {
         client = await engine.connect();
         features = resolveCustomizations(engine.name, featuresVersion(await client.loadServerVersion()));
      });

      afterAll(async () => {
         if (client) {
            await drop();
            await client.destroy();
         }
         engine.cleanup?.();
      });

      it('are accepted for every type and precision', async () => {
         const types = features.dataTypes.find(group => group.group === 'time').types;
         const suggested: string[] = [];

         for (const type of types) {
            // Firebird has no TIME(n), and dates have no precision
            const hasPrecision = type.length && engine.name !== 'firebird' && !['DATE', 'YEAR'].includes(type.name);
            for (const datePrecision of hasPrecision ? [0, 3] : [0]) {
               const column = field({ name: 'a', type: type.name, datePrecision });
               const [expression] = expressionSuggestions(column as never, features);
               if (!expression) continue;
               suggested.push(type.name);

               const label = `${type.name}(${datePrecision}) DEFAULT ${expression}`;
               await drop();
               try {
                  await client.createTable({
                     schema,
                     fields: [field({ name: 'id', type: engine.types.int }), { ...column, default: expression }],
                     foreigns: [],
                     indexes: [],
                     checks: [],
                     options: { name: TABLE, comment: '', collation: 'utf8mb4_general_ci', engine: 'InnoDB' }
                  });
                  await client.raw(`INSERT INTO ${table()} (${q('id')}) VALUES (1)`);
               }
               catch (err) {
                  throw new Error(`${label}: ${err.message}`);
               }
               const { rows } = await client.raw(`SELECT ${q('a')} FROM ${table()}`);
               expect(Object.values(rows[0])[0], label).not.toBeNull();
            }
         }

         const isOldMySQL = engine.name === 'mysql' && !features.currentDefaults.DATE;
         if (!isOldMySQL)
            expect([...new Set(suggested)]).toEqual(types.map(type => type.name).filter(name => !WITHOUT_SUGGESTION.includes(name)));
      });
   });
}
