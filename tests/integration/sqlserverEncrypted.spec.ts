/** The code of an encrypted module can't be read: saving it would put an empty one in its place, forever */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_encrypted';

for (const engine of getTestEngines().filter(({ name }) => name === 'mssql')) {
   describe.sequential('mssql encrypted modules', () => {
      let place: Place;
      const run = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         for (const sql of [
            `CREATE TABLE ${SCHEMA}.t (id INT)`,
            `CREATE VIEW ${SCHEMA}.v WITH ENCRYPTION AS SELECT 7 AS a`,
            `CREATE PROCEDURE ${SCHEMA}.p @a INT WITH ENCRYPTION AS SELECT @a AS a`,
            `CREATE FUNCTION ${SCHEMA}.f (@a INT) RETURNS INT WITH ENCRYPTION AS BEGIN RETURN @a END`,
            `CREATE TRIGGER ${SCHEMA}.tr ON ${SCHEMA}.t WITH ENCRYPTION AFTER INSERT AS SELECT 7 AS a`,
            `CREATE VIEW ${SCHEMA}.plain AS SELECT 7 AS a`
         ]) await run(sql);
      });
      afterAll(() => place?.close());

      const read = {
         v: () => place.client.getViewInformations({ schema: SCHEMA, view: 'v' }),
         p: () => place.client.getRoutineInformations({ schema: SCHEMA, routine: 'p' }),
         f: () => place.client.getFunctionInformations({ schema: SCHEMA, func: 'f' }),
         tr: () => place.client.getTriggerInformations({ schema: SCHEMA, trigger: 'tr' })
      };
      const save = {
         v: (view: never) => place.client.alterView({ view }),
         p: (routine: never) => place.client.alterRoutine({ routine }),
         f: (func: never) => place.client.alterFunction({ func }),
         tr: (trigger: never) => place.client.alterTrigger({ trigger })
      };
      const results = {
         v: `SELECT a FROM ${SCHEMA}.v`,
         p: `EXEC ${SCHEMA}.p 7`,
         f: `SELECT ${SCHEMA}.f(7) AS a`,
         tr: `INSERT INTO ${SCHEMA}.t VALUES (1)`
      };

      it.each(['v', 'p', 'f', 'tr'] as const)('%s is told and is never changed', async name => {
         const infos = await read[name]();
         expect(infos).toMatchObject({ name, sql: '', isUnreadable: true });
         for (const changes of [{}, { name: 'other' }, { sql: 'SELECT 1 AS a' }])
            await expect(save[name]({ ...infos, schema: SCHEMA, oldName: name, ...changes } as never)).rejects.toThrow(`The code of ${name} can't be read`);
         expect(await run(results[name])).toEqual([{ a: 7 }]);
         expect((await read[name]()).isUnreadable).toBe(true);
      });

      it('the parameters are still known, to run it', async () => {
         expect((await read.p()).parameters).toMatchObject([{ name: 'a', type: 'INT' }]);
      });

      it('the others are as before', async () => {
         const view = await place.client.getViewInformations({ schema: SCHEMA, view: 'plain' });
         expect(view.isUnreadable).toBe(false);
         await place.client.alterView({ view: { ...view, schema: SCHEMA, oldName: 'plain', sql: 'SELECT 8 AS a' } });
         expect(await run(`SELECT a FROM ${SCHEMA}.plain`)).toEqual([{ a: 8 }]);
      });
   });
}
