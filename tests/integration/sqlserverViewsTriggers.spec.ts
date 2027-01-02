/** Saving a view or a trigger changes only what the editor shows, and a trigger keeps its state */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_modules';
const OPTIONS = `-- who wrote it
CREATE VIEW ${SCHEMA}.v_options WITH SCHEMABINDING, VIEW_METADATA AS
SELECT id, n FROM ${SCHEMA}.t WHERE n > 0
WITH CHECK OPTION`;
const COLUMNS = `/* CREATE VIEW x AS */
CREATE VIEW ${SCHEMA}.v_columns (a, [b AS c]) -- names
WITH SCHEMABINDING
AS
SELECT id, n FROM ${SCHEMA}.t`;
const TRIGGER = `-- who wrote it
CREATE TRIGGER ${SCHEMA}.tr ON ${SCHEMA}.t
WITH EXECUTE AS OWNER
FOR INSERT, UPDATE NOT FOR REPLICATION
AS
BEGIN SET NOCOUNT ON; END`;

for (const engine of getTestEngines().filter(({ name }) => name === 'mssql')) {
   describe.sequential('mssql views and triggers', () => {
      let place: Place;
      const run = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      const text = async (name: string) => (await run(`SELECT OBJECT_DEFINITION(OBJECT_ID('${SCHEMA}.${name}')) AS d`))[0].d;
      const view = (name: string) => place.client.getViewInformations({ schema: SCHEMA, view: name });
      const trigger = (name: string) => place.client.getTriggerInformations({ schema: SCHEMA, trigger: name });
      const saveView = async (name: string, changes: object = {}) => place.client.alterView({ view: { ...await view(name), ...changes, schema: SCHEMA, oldName: name } });
      const saveTrigger = async (name: string, changes: object = {}) => place.client.alterTrigger({ trigger: { ...await trigger(name), ...changes, schema: SCHEMA, oldName: name } });
      const orderOf = (name: string) => run(`SELECT type_desc AS event, CAST(is_first AS INT) AS first, CAST(is_last AS INT) AS last FROM sys.trigger_events WHERE object_id = OBJECT_ID('${SCHEMA}.${name}') ORDER BY type`);
      /** Without the differences of a saved text: the quotes of the name, and spaces in place of OR ALTER */
      const same = (sql: string) => sql.replace(/[[\]]/g, '').replace(/\s+/g, ' ');

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         await run(`CREATE TABLE ${SCHEMA}.t (id INT PRIMARY KEY, n INT)`);
         for (const sql of [OPTIONS, COLUMNS, TRIGGER]) await run(sql);
      });
      afterAll(() => place?.close());

      it('a view keeps its options and comments', async () => {
         expect((await view('v_options')).sql).toBe(`SELECT id, n FROM ${SCHEMA}.t WHERE n > 0\nWITH CHECK OPTION`);
         await saveView('v_options');
         expect(same(await text('v_options'))).toBe(same(OPTIONS));
         await saveView('v_options', { sql: `SELECT id FROM ${SCHEMA}.t` });
         expect(same(await text('v_options'))).toMatch(/^-- who wrote it .* WITH SCHEMABINDING, VIEW_METADATA AS SELECT id FROM it_modules\.t$/);
      });

      it('a view shows the names of its columns, that go with the query', async () => {
         const { sql } = await view('v_columns');
         expect(sql).toBe(`(a, [b AS c]) -- names\nWITH SCHEMABINDING\nAS\nSELECT id, n FROM ${SCHEMA}.t`);
         await saveView('v_columns');
         expect(same(await text('v_columns'))).toBe(same(COLUMNS));
         await saveView('v_columns', { sql: `(a, b, c) AS SELECT id, n, 1 FROM ${SCHEMA}.t` });
         expect(Object.keys((await place.client.raw(`SELECT TOP 1 * FROM (SELECT 1 AS x) y LEFT JOIN ${SCHEMA}.v_columns ON 1 = 0`)).rows[0])).toEqual(['x', 'a', 'b', 'c']);
         await saveView('v_columns', { sql: `SELECT id FROM ${SCHEMA}.t` });
         expect((await view('v_columns')).sql).toBe(`SELECT id FROM ${SCHEMA}.t`);
      });

      it('a view keeps them with another name', async () => {
         await saveView('v_options', { name: 'v new' });
         expect(await text('[v new]')).toContain('WITH SCHEMABINDING, VIEW_METADATA');
         expect(await text('v_options')).toBeNull();
      });

      it('a trigger keeps its options and comments', async () => {
         await saveTrigger('tr');
         expect(same(await text('tr'))).toBe(same(TRIGGER));
         await saveTrigger('tr', { event: ['INSERT', 'DELETE'], sql: 'SELECT 1 AS a' });
         expect(same(await text('tr'))).toMatch(/WITH EXECUTE AS OWNER AFTER INSERT, DELETE NOT FOR REPLICATION AS SELECT 1 AS a$/);
         await saveTrigger('tr', { event: ['INSERT', 'UPDATE'] });
      });

      it('a trigger keeps its order', async () => {
         await run(`EXEC sp_settriggerorder '${SCHEMA}.tr', 'First', 'INSERT'; EXEC sp_settriggerorder '${SCHEMA}.tr', 'Last', 'UPDATE'`);
         const order = [{ event: 'INSERT', first: 1, last: 0 }, { event: 'UPDATE', first: 0, last: 1 }];
         await saveTrigger('tr', { sql: 'SELECT 2 AS a' });
         expect(await orderOf('tr')).toEqual(order);
         await saveTrigger('tr', { event: ['UPDATE'] });
         expect(await orderOf('tr')).toEqual([order[1]]);
      });

      it('a disabled trigger stays disabled, also with another name', async () => {
         await place.client.disableTrigger({ schema: SCHEMA, trigger: 'tr' });
         await saveTrigger('tr');
         expect((await trigger('tr')).enabled).toBe(false);
         await saveTrigger('tr', { name: 'tr]new' });
         expect((await trigger('tr]new')).enabled).toBe(false);
         expect(await orderOf('[tr]]new]')).toEqual([{ event: 'UPDATE', first: 0, last: 1 }]);
         expect(await text('[tr]]new]')).toContain('WITH EXECUTE AS OWNER');
      });
   });
}
