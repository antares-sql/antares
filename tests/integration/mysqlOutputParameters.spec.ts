/** A procedure with output parameters is run with variables, and their values are shown */
import { buildProcedureRun, callParameters } from 'common/libs/routineCalls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_outputs';

for (const engine of getTestEngines().filter(({ name }) => ['mysql', 'maria'].includes(name))) {
   describe.sequential(`${engine.name} output parameters`, () => {
      let place: Place;
      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
      });
      afterAll(async () => {
         await place.reset();
         await place.close();
      });

      it.each([
         ['io', 'a INT, INOUT b VARCHAR(20), OUT `c d` INT', 'BEGIN SET b = CONCAT(b, a); SET `c d` = a + 1; END', ['1', 'it\'s'], [{ b: 'it\'s1', 'c d': 2 }]],
         ['empty', 'INOUT b INT', 'SET b = IFNULL(b, 7)', [], [{ b: 7 }]],
         ['rows', 'OUT n INT', 'BEGIN SELECT 5 AS five; SET n = 2; END', [], [{ n: 2 }]]
      ])('%s', async (name, parameters, body, values, expected) => {
         await place.client.raw(`CREATE PROCEDURE ${SCHEMA}.${name} (${parameters}) ${body}`, { split: false });
         const infos = await place.client.getRoutineInformations({ schema: SCHEMA, routine: name });
         const sql = buildProcedureRun(engine.name as 'mysql', name, callParameters(engine.name as 'mysql', infos.parameters, true), values, SCHEMA);
         const results = [await place.client.raw(sql, { schema: SCHEMA })].flat();
         expect(results[results.length - 1].rows.map((row: object) => JSON.parse(JSON.stringify(row)))).toEqual(
            expected.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'number' ? expect.toSatisfy((n: unknown) => Number(n) === value) : value])))
         );
      });
   });
}
