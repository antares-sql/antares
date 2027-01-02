/** A view, routine or trigger with another name is the same object: it keeps its permissions, its triggers and its comments */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_rename';
const NEW = 'it\'s [new]';

for (const engine of getTestEngines().filter(({ name }) => name === 'mssql')) {
   describe.sequential('mssql renamed modules', () => {
      let place: Place;
      const run = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      const idOf = async (name: string) => (await run(`SELECT OBJECT_ID(N'${SCHEMA}.${name.replaceAll('\'', '\'\'')}') AS id`))[0].id;
      const newName = `[${NEW.replaceAll(']', ']]')}]`;
      const state = async (name: string) => {
         const id = await idOf(name);
         return {
            id,
            permissions: await run(`SELECT permission_name, state_desc, USER_NAME(grantee_principal_id) AS grantee FROM sys.database_permissions WHERE class = 1 AND major_id = ${id} ORDER BY 1`),
            comments: await run(`SELECT minor_id, CAST(value AS NVARCHAR(99)) AS value FROM sys.extended_properties WHERE class = 1 AND major_id = ${id} ORDER BY 1`),
            triggers: await run(`SELECT name, CAST(is_disabled AS INT) AS is_disabled FROM sys.triggers WHERE parent_id = ${id} ORDER BY 1`)
         };
      };
      const view = async (changes: object) => place.client.alterView({ view: { ...await place.client.getViewInformations({ schema: SCHEMA, view: 'v' }), schema: SCHEMA, oldName: 'v', ...changes } });
      const routine = async (changes: object) => place.client.alterRoutine({ routine: { ...await place.client.getRoutineInformations({ schema: SCHEMA, routine: 'p' }), schema: SCHEMA, oldName: 'p', ...changes } });
      const func = async (changes: object) => place.client.alterFunction({ func: { ...await place.client.getFunctionInformations({ schema: SCHEMA, func: 'f' }), schema: SCHEMA, oldName: 'f', ...changes } });
      const trigger = async (changes: object) => place.client.alterTrigger({ trigger: { ...await place.client.getTriggerInformations({ schema: SCHEMA, trigger: 'tr' }), schema: SCHEMA, oldName: 'tr', ...changes } });

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
      });
      beforeEach(async () => {
         await place.reset();
         for (const sql of [
            `CREATE TABLE ${SCHEMA}.t (id INT, n INT)`,
            `CREATE TABLE ${SCHEMA}.other (id INT)`,
            `CREATE VIEW ${SCHEMA}.v AS SELECT id, n FROM ${SCHEMA}.t`,
            `CREATE TRIGGER ${SCHEMA}.on_view ON ${SCHEMA}.v INSTEAD OF INSERT AS SET NOCOUNT ON`,
            `DISABLE TRIGGER ${SCHEMA}.on_view ON ${SCHEMA}.v`,
            `CREATE PROCEDURE ${SCHEMA}.p @a INT = 1 AS SELECT @a AS a`,
            `CREATE FUNCTION ${SCHEMA}.f (@a INT) RETURNS INT AS BEGIN RETURN @a END`,
            `CREATE TRIGGER ${SCHEMA}.tr ON ${SCHEMA}.t AFTER INSERT AS SET NOCOUNT ON`,
            `CREATE TRIGGER ${SCHEMA}.second ON ${SCHEMA}.t AFTER INSERT AS SET NOCOUNT ON`,
            `DISABLE TRIGGER ${SCHEMA}.tr ON ${SCHEMA}.t`,
            `EXEC sp_settriggerorder '${SCHEMA}.tr', 'Last', 'INSERT'`,
            `GRANT SELECT, INSERT ON ${SCHEMA}.v TO public`,
            `DENY DELETE ON ${SCHEMA}.v TO guest`,
            `GRANT EXECUTE ON ${SCHEMA}.p TO public`,
            `GRANT EXECUTE ON ${SCHEMA}.f TO public`,
            `EXEC sys.sp_addextendedproperty N'MS_Description', N'a view', 'SCHEMA', '${SCHEMA}', 'VIEW', 'v'`,
            `EXEC sys.sp_addextendedproperty N'MS_Description', N'its column', 'SCHEMA', '${SCHEMA}', 'VIEW', 'v', 'COLUMN', 'n'`
         ]) await run(sql);
      });
      afterAll(() => place?.close());

      it.each([['v', view], ['p', routine], ['f', func]] as const)('%s keeps what it has', async (name, save) => {
         const before = await state(name);
         expect(before.permissions).not.toEqual([]);
         await save({ name: NEW });
         expect(await state(newName)).toEqual(before);
         expect(await idOf(name)).toBeNull();
         const [{ d }] = await run(`SELECT OBJECT_DEFINITION(${before.id}) AS d`);
         expect(d).toContain(`[${SCHEMA}].${newName}`);
      });

      it('a trigger keeps its state', async () => {
         const id = await idOf('tr');
         await trigger({ name: NEW });
         expect(await idOf(newName)).toBe(id);
         expect(await run(`SELECT CAST(t.is_disabled AS INT) AS disabled, CAST(e.is_last AS INT) AS last FROM sys.triggers t JOIN sys.trigger_events e ON e.object_id = t.object_id WHERE t.object_id = ${id}`)).toEqual([{ disabled: 1, last: 1 }]);
      });

      it.each([NEW, 'tr'])('a trigger goes to another table, as %s', async name => {
         await trigger({ name, table: 'other' });
         const saved = await place.client.getTriggerInformations({ schema: SCHEMA, trigger: name });
         expect(saved).toMatchObject({ table: 'other', enabled: false });
         expect((await state('t')).triggers.map((row: { name: string }) => row.name)).toEqual(['second']);
      });

      it.each([
         ['v', view, { sql: 'SELECT missing FROM nowhere.t' }],
         ['p', routine, { sql: 'SELEC 1' }],
         ['f', func, { sql: 'BEGIN RETURN END' }],
         ['tr', trigger, { sql: 'SELEC 1' }],
         ['tr', trigger, { sql: 'SELEC 1', table: 'other' }]
      ] as const)('%s stays as it is if the new one cannot be saved', async (name, save, changes) => {
         const before = await state(name);
         const [{ d }] = await run(`SELECT OBJECT_DEFINITION(${before.id}) AS d`);
         await expect(save({ ...changes, name: NEW })).rejects.toThrow();
         expect(await state(name)).toEqual(before);
         expect(await run(`SELECT OBJECT_DEFINITION(${before.id}) AS d`)).toEqual([{ d }]);
         expect(await idOf(newName)).toBeNull();
      });

      it('never takes the name of another object', async () => {
         await expect(view({ name: 'p' })).rejects.toThrow();
         expect(await idOf('v')).not.toBeNull();
         expect((await place.client.getRoutineInformations({ schema: SCHEMA, routine: 'p' })).sql).toBe('SELECT @a AS a');
      });
   });
}
