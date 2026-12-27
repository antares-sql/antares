import { ExportFormat, formatRows } from 'common/libs/exportRows';
import { describe, expect, it } from 'vitest';

import { formatBatches } from '../../../src/main/libs/dataExport/rowsFormat';
import { RowsBatch } from '../../../src/main/libs/db/core/contracts';

const fields = [{ name: 'id', type: 'INT' }, { name: 'name', type: 'VARCHAR' }, { name: 'id', type: 'INT' }];
const rows = [[1, 'a', 10], [2, 'it\'s', 20], [3, null, 30], [4, 'd', 40], [5, 'e', 50]];
const objects = rows.map(([a, b, c]) => ({ id: a, name: b, id_2: c }));

const batches = (size: number): RowsBatch[] => {
   const list: RowsBatch[] = [];
   for (let i = 0; i < rows.length; i += size) list.push({ fields, rows: rows.slice(i, i + size) });
   return list;
};

const format = async (type: ExportFormat, size: number, extra: object = {}) => {
   async function * source () {
      yield * batches(size);
   }
   let text = '';
   for await (const chunk of formatBatches(source(), { type, table: 'people', client: 'mysql', ...extra })) text += chunk;
   return text;
};

const fieldsInfo = { id: { type: 'INT', datePrecision: undefined as number }, name: { type: 'VARCHAR', datePrecision: undefined as number }, id_2: { type: 'INT', datePrecision: undefined as number } };

describe('formatBatches', () => {
   it.each(['csv', 'json', 'php', 'md'] as ExportFormat[])('writes %s in blocks as the grid writes all the rows', async (type) => {
      const expected = formatRows({ type, content: objects, table: 'people', client: 'mysql', fields: fieldsInfo });
      expect(await format(type, 5)).toBe(expected);
      if (type !== 'md') expect(await format(type, 2)).toBe(expected);
   });

   it('writes SQL INSERT in blocks with the statements split as asked', async () => {
      const sqlOptions = { sqlInsertAfter: 2, sqlInsertDivider: 'rows' as const, targetTable: '' };
      const expected = formatRows({ type: 'sql', content: objects, table: 'people', client: 'mysql', fields: fieldsInfo, sqlOptions });
      expect(await format('sql', 2, { sqlOptions })).toBe(expected);
   });

   it('leaves out the columns at the given positions, also with a repeated name', async () => {
      const sqlOptions = { sqlInsertAfter: 2, sqlInsertDivider: 'rows' as const, targetTable: '' };
      const content = objects.map(({ id, name }) => ({ id, name }));
      const expected = formatRows({ type: 'sql', content, table: 'people', client: 'mysql', fields: fieldsInfo, sqlOptions });
      expect(await format('sql', 2, { sqlOptions, omitColumns: [2] })).toBe(expected);
   });

   it('writes CSV with the options of the dialog', async () => {
      const csvOptions = { header: false, fieldDelimiter: ',', linesTerminator: '\\r\\n', stringDelimiter: 'single' };
      const expected = formatRows({ type: 'csv', content: objects, table: 'people', csvOptions });
      expect(await format('csv', 2, { csvOptions })).toBe(expected);
   });

   it('writes an empty result as the grid does', async () => {
      async function * empty () {
         yield { fields, rows: [] } as RowsBatch;
      }
      for (const type of ['csv', 'json', 'md'] as ExportFormat[]) {
         let text = '';
         for await (const chunk of formatBatches(empty(), { type, table: 'people', client: 'mysql' })) text += chunk;
         expect(text).toBe(formatRows({ type, content: [], table: 'people' }));
      }
   });
});
