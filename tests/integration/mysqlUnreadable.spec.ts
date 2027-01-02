/** MySQL and MariaDB give no code of a routine to who isn't allowed to read it: saving it would put an empty one in its place */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_unreadable';
const OWNER = '\'it_unread_owner\'@\'%\'';
const READER = '\'it_unread_user\'@\'%\'';
const PASSWORD = 'Reader_Pass1!';

for (const engine of getTestEngines().filter(({ name }) => ['mysql', 'maria'].includes(name))) {
   describe.sequential(`${engine.name} routines the user can't read`, () => {
      let place: Place;
      let reader: Place['client'];
      const raw = async (client: Place['client'], sql: string) => (await client.raw(sql, { split: false })).rows;
      const dropUsers = async () => {
         for (const user of [OWNER, READER]) await raw(place.client, `DROP USER IF EXISTS ${user}`);
      };

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         await dropUsers();
         for (const sql of [
            `CREATE USER ${OWNER} IDENTIFIED BY '${PASSWORD}'`,
            `CREATE USER ${READER} IDENTIFIED BY '${PASSWORD}'`,
            `GRANT ALL ON ${SCHEMA}.* TO ${OWNER}`,
            `GRANT SELECT, EXECUTE, CREATE ROUTINE, ALTER ROUTINE ON ${SCHEMA}.* TO ${READER}`,
            `CREATE DEFINER=${OWNER} PROCEDURE ${SCHEMA}.p (IN a INT, IN b DECIMAL(12,2)) READS SQL DATA COMMENT 'A note' SELECT 7 AS a`,
            `CREATE DEFINER=${OWNER} FUNCTION ${SCHEMA}.f (a VARCHAR(20)) RETURNS DECIMAL(10,2) DETERMINISTIC NO SQL SQL SECURITY INVOKER RETURN 7`
         ]) await raw(place.client, sql);
         reader = await engine.connect({ overrides: { user: 'it_unread_user', password: PASSWORD } });
      });
      afterAll(async () => {
         await reader?.destroy();
         await dropUsers();
         await place.close();
      });

      const read = {
         p: (client: Place['client'], routine = 'p') => client.getRoutineInformations({ schema: SCHEMA, routine }),
         f: (client: Place['client'], func = 'f') => client.getFunctionInformations({ schema: SCHEMA, func })
      };
      const save = {
         p: (routine: unknown) => reader.alterRoutine({ routine }),
         f: (func: unknown) => reader.alterFunction({ func })
      };

      it.each(['p', 'f'] as const)('%s is told and is never changed', async name => {
         const before = await read[name](place.client);
         expect(before.isUnreadable).toBeFalsy();
         const infos = await read[name](reader);
         for (const changes of [{}, { name: 'other' }, { sql: name === 'p' ? 'SELECT 1 AS a' : 'RETURN 1' }])
            await expect(save[name]({ ...infos, schema: SCHEMA, oldName: name, ...changes })).rejects.toThrow(`The code of ${name} can't be read`);
         expect(await read[name](place.client)).toEqual(before);
         // All the rest is known, also to run it
         expect(infos).toEqual({ ...before, sql: '', isUnreadable: true });
      });

      it('the ones of the user are saved as before', async () => {
         await raw(reader, `CREATE PROCEDURE ${SCHEMA}.mine (IN a INT) SELECT 7 AS a`);
         const infos = await read.p(reader, 'mine');
         expect(infos).toMatchObject({ sql: 'SELECT 7 AS a' });
         await save.p({ ...infos, schema: SCHEMA, oldName: 'mine', sql: 'SELECT 8 AS a' });
         expect((await read.p(reader, 'mine')).sql).toBe('SELECT 8 AS a');
      });
   });
}
