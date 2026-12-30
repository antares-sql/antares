/** Rows edited and deleted from the result of a query, that can have other names, or only some of the columns of the table */
import { TableField } from 'common/interfaces/antares';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { fieldForKey } from '@/libs/charts/chartFields';
import { areRowsEditable, columnName, toRowChanges } from '@/libs/rowEdits';
import { unproxify } from '@/libs/unproxify';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_query_rows';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} rows changed from a query`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const drop = () => client.raw(`DROP TABLE ${table()}`).catch((): null => null);

      const create = async (key = '') => {
         await drop();
         await client.raw(`CREATE TABLE ${table()} (${q('a')} INTEGER NOT NULL, ${q('b')} INTEGER NOT NULL, ${q('label')} VARCHAR(10)${key})`);
         for (const values of ['1, 2, \'x\'', '2, 1, \'x\'', ...(key ? ['2, 3, \'y\''] : ['3, 3, \'y\'', '3, 3, \'y\''])])
            await client.raw(`INSERT INTO ${table()} (${q('a')}, ${q('b')}, ${q('label')}) VALUES (${values})`);
      };

      const stored = async () => {
         const { rows } = await client.raw(`SELECT ${q('a')}, ${q('b')}, ${q('label')} FROM ${table()}`);
         return rows.map((row: Record<string, unknown>) => Object.values(row).join(' ')).sort();
      };

      /** The rows of a query tab, and what the grid sends for the ones chosen */
      const choose = async (columns: string, select: (values: unknown[], index: number) => boolean) => {
         const { rows, fields } = await client.raw(`SELECT ${columns} FROM ${table()}`, { nest: true, details: true, schema, autocommit: true });
         const byKey: Record<string, TableField> = Object.fromEntries(Object.keys(rows[0]).map(key => [key, fieldForKey(fields, key)]));
         expect(areRowsEditable(byKey)).toBe(true);
         const primary = fields.filter((field: TableField) => field.key === 'pri');
         return {
            byKey,
            rows: rows.filter((row: object, i: number) => select(Object.values(row), i)) as Record<string, unknown>[],
            target: { uid, schema: fields[0].schema, table: fields[0].table, primary: primary.length === 1 ? columnName(primary[0]) : undefined }
         };
      };
      type Result = { status: string; response: string };

      const deleteFrom = async (columns: string, select: (values: unknown[], index: number) => boolean) => {
         const { byKey, rows, target } = await choose(columns, select);
         return await ipc.invoke('delete-table-rows', unproxify({ ...target, rows: rows.map(row => toRowChanges(row, {}, byKey).orgRow) })) as Result;
      };

      /** Changes the column at `position` of the rows chosen */
      const edit = async (columns: string, select: (values: unknown[], index: number) => boolean, position: number, contents: unknown[], beforeSaving?: () => Promise<unknown>) => {
         const { byKey, rows, target } = await choose(columns, select);
         expect(rows).toHaveLength(contents.length);
         await beforeSaving?.();
         return await ipc.invoke('update-table-rows', unproxify({
            ...target,
            rows: rows.map((row, i) => {
               const key = Object.keys(row)[position];
               return toRowChanges({ ...row, [key]: contents[i] }, { [key]: { type: byKey[key].type, content: contents[i], original: row[key] } }, byKey);
            })
         })) as Result;
      };
      const only = (matches: (values: unknown[]) => boolean) => {
         let isFirst = true;
         return (values: unknown[]) => matches(values) && isFirst && !(isFirst = false);
      };

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
      });

      afterAll(async () => {
         if (!client) return;
         await drop();
         await client.destroy();
      });

      describe('without a key', () => {
         beforeEach(async () => await create());

         it('finds the row by its values', async () => {
            expect(await deleteFrom('*', ([a]) => a === 1)).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['2 1 x', '3 3 y', '3 3 y']);
         });

         it('knows the columns behind their aliases', async () => {
            const swapped = `${q('a')} AS ${q('b')}, ${q('b')} AS ${q('a')}, ${q('label')}`;
            expect(await deleteFrom(swapped, ([a]) => a === 1)).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['2 1 x', '3 3 y', '3 3 y']);
         });

         it('deletes nothing when other rows have the values shown', async () => {
            const result = await deleteFrom(q('label'), ([label], i) => label === 'x' && i === 0);
            expect(result).toMatchObject({ status: 'error', response: expect.stringContaining('Nothing was changed: 2 rows') });
            expect(await stored()).toEqual(['1 2 x', '2 1 x', '3 3 y', '3 3 y']);

            expect(await deleteFrom(q('label'), ([label]) => label === 'x')).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['3 3 y', '3 3 y']);
         });

         it('never deletes both of two equal rows for one', async () => {
            const result = await deleteFrom('*', only(([a]) => a === 3));
            expect(result.status).toBe(engine.name === 'pg' ? 'error' : 'success');
            expect(await stored()).toEqual(['1 2 x', '2 1 x', '3 3 y', ...(engine.name === 'pg' ? ['3 3 y'] : [])]);

            expect(await deleteFrom('*', ([a]) => a === 3)).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['1 2 x', '2 1 x']);
         });

         it('edits the row found by its values, also behind aliases', async () => {
            expect(await edit('*', ([a]) => a === 1, 2, ['new'])).toMatchObject({ status: 'success' });
            const swapped = `${q('a')} AS ${q('b')}, ${q('b')} AS ${q('a')}, ${q('label')}`;
            expect(await edit(swapped, ([a]) => a === 2, 0, [9])).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['1 2 new', '3 3 y', '3 3 y', '9 1 x']);
         });

         it('edits nothing when other rows have the values shown', async () => {
            expect(await edit(q('label'), only(([label]) => label === 'x'), 0, ['new'])).toMatchObject({ status: 'error', response: expect.stringContaining('Nothing was changed: 2 rows') });
            expect(await stored()).toEqual(['1 2 x', '2 1 x', '3 3 y', '3 3 y']);
         });

         it('edits only one of two equal rows', async () => {
            expect((await edit('*', only(([a]) => a === 3), 2, ['new'])).status).toBe(engine.name === 'pg' ? 'error' : 'success');
            expect(await stored()).toEqual(['1 2 x', '2 1 x', ...(engine.name === 'pg' ? ['3 3 y'] : ['3 3 new']), '3 3 y'].sort());
         });

         it('tells when the row is not there anymore, and keeps the others as they were', async () => {
            const change = () => client.raw(`UPDATE ${table()} SET ${q('label')} = 'other' WHERE ${q('a')} = 2`);
            expect(await edit('*', ([a]) => a !== 3, 2, ['new', 'new'], change)).toMatchObject({ status: 'error', response: expect.stringContaining('not in the table anymore') });
            expect(await stored()).toEqual(['1 2 x', '2 1 other', '3 3 y', '3 3 y']);
         });

         // The first change makes the rows equal: the second must not touch both
         it('edits a row that becomes equal to the next one', async () => {
            await client.raw(`DELETE FROM ${table()}`);
            for (const a of [1, 2]) await client.raw(`INSERT INTO ${table()} (${q('a')}, ${q('b')}, ${q('label')}) VALUES (${a}, 0, 'x')`);
            const { status } = await edit('*', () => true, 0, [2, 3]);
            expect(status).toBe(engine.name === 'pg' ? 'error' : 'success');
            expect(await stored()).toEqual(engine.name === 'pg' ? ['1 0 x', '2 0 x'] : ['2 0 x', '3 0 x']);
         });
      });

      describe('with a key', () => {
         beforeEach(async () => {
            await create(`, PRIMARY KEY (${q('a')})`).catch((): null => null); // The third row has the key of the second
         });
         const change = (column: string, value: string) => () => client.raw(`UPDATE ${table()} SET ${q(column)} = ${value} WHERE ${q('a')} = 2`);

         it('does not write over a value changed after it was read, in none of the rows', async () => {
            // In another case only: the collation of some engines would find it equal
            for (const value of ['\'other\'', 'NULL', '\'X\'']) {
               await change('label', '\'x\'')();
               expect(await edit('*', () => true, 2, ['new', 'new'], change('label', value))).toMatchObject({ status: 'error', response: expect.stringContaining('"label"') });
               expect(await stored()).toEqual(['1 2 x', `2 1 ${value === 'NULL' ? '' : value.replaceAll('\'', '')}`]);
            }
         });

         it('writes when only the other columns changed, or the value is already the new one', async () => {
            expect(await edit('*', ([a]) => a === 2, 2, ['new'], change('b', '7'))).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['1 2 x', '2 7 new']);
            expect(await edit('*', ([a]) => a === 2, 2, ['same'], change('label', '\'same\''))).toMatchObject({ status: 'success' });
            expect(await stored()).toEqual(['1 2 x', '2 7 same']);
         });

         it('reads the rows again only if a value is not stored as it was typed', async () => {
            expect(await edit('*', ([a]) => a === 2, 1, ['5'])).toEqual({ status: 'success', response: { reload: false } });
            expect(await edit('*', ([a]) => a === 2, 0, ['4'])).toEqual({ status: 'success', response: { reload: false } }); // The key itself
            expect(await edit('*', ([a]) => a === 4, 1, ['0006'])).toEqual({ status: 'success', response: { reload: true } });
            expect(await stored()).toEqual(['1 2 x', '4 6 x']);
         });
      });

      it('with only one column of the key, deletes only a row that no other can be', async () => {
         await create(`, PRIMARY KEY (${q('a')}, ${q('b')})`);
         expect(await deleteFrom(q('a'), only(([a]) => a === 2))).toMatchObject({ status: 'error' });
         expect(await stored()).toEqual(['1 2 x', '2 1 x', '2 3 y']);
         expect(await deleteFrom(q('a'), ([a]) => a === 1)).toMatchObject({ status: 'success' });
         expect(await stored()).toEqual(['2 1 x', '2 3 y']);
      });

      it('with only one column of the key, edits only a row that no other can be', async () => {
         await create(`, PRIMARY KEY (${q('a')}, ${q('b')})`);
         const columns = `${q('a')}, ${q('label')}`;
         // One of them is not the other: the values shown are not the ones of all the columns
         expect(await edit(q('a'), only(([a]) => a === 2), 0, [5])).toMatchObject({ status: 'error' });
         expect(await stored()).toEqual(['1 2 x', '2 1 x', '2 3 y']);
         expect(await edit(columns, ([a]) => a === 1, 1, ['new'])).toMatchObject({ status: 'success' });
         expect(await stored()).toEqual(['1 2 new', '2 1 x', '2 3 y']);
      });

      it('with the name of the key given to another column', async () => {
         await create(`, PRIMARY KEY (${q('a')})`).catch((): null => null); // The third row has the key of the second
         expect(await stored()).toEqual(['1 2 x', '2 1 x']);
         expect(await deleteFrom(`${q('b')} AS ${q('a')}`, ([value]) => value === 2)).toMatchObject({ status: 'success' });
         expect(await stored()).toEqual(['2 1 x']);
      });
   });
}
