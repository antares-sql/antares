/** What the trigger editor doesn't show must stay as it was after a save: state, position, comment, SQL SECURITY */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const BODY = `-- begin; first
DECLARE VARIABLE N INTEGER = 1;
Begin
   NEW.N = N; -- the end
END`;

for (const engine of getTestEngines().filter(({ name }) => name === 'firebird')) {
   describe.sequential('firebird triggers', () => {
      let place: Place;
      let security: string;

      const run = (sql: string) => place.client.raw(sql, { split: false });
      const info = (trigger = 'TR') => place.client.getTriggerInformations({ schema: place.schema, trigger });
      const save = async (changes: Record<string, unknown> = {}, name = 'TR') => {
         await place.client.alterTrigger({ trigger: { ...await info(name), ...changes, schema: place.schema, oldName: name } });
      };
      const stored = async () => {
         const { rows } = await run(`
            SELECT TRIM(RDB$TRIGGER_NAME) AS "name", TRIM(RDB$RELATION_NAME) AS "table", RDB$TRIGGER_TYPE AS "type", RDB$TRIGGER_SEQUENCE AS "position", RDB$TRIGGER_INACTIVE AS "inactive",
               ${security ? 'RDB$SQL_SECURITY' : 'NULL'} AS "security", CAST(RDB$DESCRIPTION AS VARCHAR(100)) AS "comment"
            FROM RDB$TRIGGERS WHERE RDB$SYSTEM_FLAG = 0 ORDER BY 1`);
         return rows;
      };
      const original = () => ({ name: 'TR', table: 'T', type: 1, position: 7, inactive: 1, security: security ? true : null as boolean, comment: 'it\'s mine' });

      beforeAll(async () => {
         place = await openPlace(engine, 'it_triggers');
      });
      beforeEach(async () => {
         await place.reset();
         security = place.client.isServerVersionInRange({ minVersion: '4.0' }) ? 'SQL SECURITY DEFINER' : '';
         await run('CREATE TABLE T (ID INTEGER, N INTEGER)');
         await run('CREATE TABLE OTHER (ID INTEGER, N INTEGER)');
         await run(`CREATE TRIGGER TR FOR T INACTIVE BEFORE INSERT POSITION 7 ${security} AS\n${BODY}`);
         await run('COMMENT ON TRIGGER TR IS \'it\'\'s mine\'');
      });
      afterAll(() => place?.close());

      it('show all their code', async () => {
         expect(await info()).toMatchObject({ name: 'TR', table: 'T', activation: 'BEFORE', event: ['INSERT'], sql: BODY });
      });

      it('keep the rest when their code is saved', async () => {
         await save({ sql: BODY.replace('= 1', '= 2'), event: ['INSERT', 'UPDATE'] });
         expect(await stored()).toEqual([{ ...original(), type: 17 }]);
         expect((await info()).sql).toBe(BODY.replace('= 1', '= 2'));
      });

      it('keep the rest when they change name or table', async () => {
         await save({ name: 'new "name' });
         expect(await stored()).toEqual([{ ...original(), name: 'new "name' }]);
         await save({ table: 'OTHER' }, 'new "name');
         expect(await stored()).toEqual([{ ...original(), name: 'new "name', table: 'OTHER' }]);
         expect((await info('new "name')).sql).toBe(BODY);
      });

      it('of the whole database are opened and saved, without a table', async () => {
         await run('CREATE TABLE LOGS (ID INTEGER)');
         const DB_BODY = 'BEGIN INSERT INTO LOGS VALUES (1); END';
         await run(`CREATE TRIGGER DB INACTIVE ON TRANSACTION START POSITION 3 ${security} AS ${DB_BODY}`);
         await run('COMMENT ON TRIGGER DB IS \'a note\'');
         await run(`CREATE TRIGGER DDL INACTIVE AFTER CREATE TABLE OR DROP VIEW POSITION 4 AS ${DB_BODY}`);
         expect(await info('DB')).toEqual({ name: 'DB', databaseEvent: 'ON TRANSACTION START', sql: DB_BODY });
         expect(await info('DDL')).toEqual({ name: 'DDL', databaseEvent: 'DDL', sql: DB_BODY });

         const before = await stored();
         for (const name of ['DB', 'DDL']) {
            await save({ sql: DB_BODY.replace('1', '2') }, name);
            expect((await info(name)).sql).toBe(DB_BODY.replace('1', '2'));
         }
         expect(await stored()).toEqual(before);
         await save({ name: 'DB2' }, 'DB');
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         expect(await stored()).toEqual(before.map((row: any) => row.name === 'DB' ? { ...row, name: 'DB2' } : row));
         await expect(save({ name: 'DDL2' }, 'DDL')).rejects.toThrow('DDL trigger');
         expect((await info('DDL')).sql).toBe(DB_BODY.replace('1', '2'));
      });

      it('stay as they were if the new code is wrong', async () => {
         for (const change of [{}, { name: 'NEW_NAME' }, { table: 'OTHER' }])
            await expect(save({ ...change, sql: 'BEGIN NEW.MISSING = 1; END' })).rejects.toThrow();
         expect(await stored()).toEqual([original()]);
         expect((await info()).sql).toBe(BODY);
      });

      it('of the same name are not changed by the one that is not there anymore', async () => {
         const trigger = { ...await info(), schema: place.schema, sql: 'BEGIN END', oldName: 'GONE' };
         await expect(place.client.alterTrigger({ trigger })).rejects.toThrow();
         expect((await info()).sql).toBe(BODY);
      });

      it('active ones without anything declared stay so, with their events in any order', async () => {
         await run('CREATE TRIGGER PLAIN FOR T AFTER UPDATE OR INSERT AS BEGIN END');
         expect(await info('PLAIN')).toMatchObject({ activation: 'AFTER', event: ['UPDATE', 'INSERT'] });
         const before = (await stored()).find(({ name }: { name: string }) => name === 'PLAIN');
         await save({}, 'PLAIN');
         await save({ name: 'RENAMED' }, 'PLAIN');
         expect((await stored()).find(({ name }: { name: string }) => name === 'RENAMED')).toEqual({ ...before, name: 'RENAMED' });
         expect(before).toMatchObject({ inactive: 0, position: 0, security: null, comment: null });
      });
   });
}
