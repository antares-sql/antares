/** In MySQL and MariaDB a procedure and a function can have the same name: each one has its own parameters */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_same_name';

for (const engine of getTestEngines().filter(({ name }) => ['mysql', 'maria'].includes(name))) {
   describe.sequential(`${engine.name} procedure and function with the same name`, () => {
      let place: Place;
      const raw = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      const readProcedure = () => place.client.getRoutineInformations({ schema: SCHEMA, routine: 'x' });
      const readFunction = () => place.client.getFunctionInformations({ schema: SCHEMA, func: 'x' });

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         await raw(`CREATE PROCEDURE ${SCHEMA}.x (IN a INT, IN b VARCHAR(20)) SELECT CONCAT(a, b) AS result`);
         await raw(`CREATE FUNCTION ${SCHEMA}.x (z INT) RETURNS INT DETERMINISTIC RETURN z * 7`);
      });
      afterAll(() => place?.close());

      it('are read with their own parameters', async () => {
         expect((await readProcedure()).parameters).toMatchObject([{ name: 'a', type: 'INT', context: 'IN' }, { name: 'b', type: 'VARCHAR', context: 'IN' }]);
         expect((await readFunction()).parameters).toMatchObject([{ name: 'z', type: 'INT', context: 'IN' }]);
      });

      it('are saved as they are, without changing the other', async () => {
         const [procedure, func] = [await readProcedure(), await readFunction()];
         await place.client.alterFunction({ func: { ...func, schema: SCHEMA, oldName: 'x', sql: 'RETURN z * 8' } });
         expect(await raw(`SELECT ${SCHEMA}.x(1) AS result`)).toEqual([{ result: 8 }]);
         expect(await readProcedure()).toEqual(procedure);

         await place.client.alterRoutine({ routine: { ...procedure, schema: SCHEMA, oldName: 'x', sql: 'SELECT CONCAT(b, a) AS result' } });
         expect((await raw(`CALL ${SCHEMA}.x(1, 'n')`))[0]).toMatchObject({ result: 'n1' });
         expect(await raw(`SELECT ${SCHEMA}.x(1) AS result`)).toEqual([{ result: 8 }]);
      });
   });
}
