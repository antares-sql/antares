import { describe, expect, it } from 'vitest';

import { QueryResult, TableField } from '../../../src/common/interfaces/antares';
import { chartFields, chartRows, fieldForKey } from '../../../src/renderer/libs/charts/chartFields';

const field = (props: Partial<TableField>) => ({ schema: 's', type: 'INT', ...props }) as TableField;
const result = (fields: TableField[], rows: Record<string, unknown>[]) => ({ fields, rows, keys: [], report: null, duration: 0 }) as QueryResult;

describe('columns of a result as the chart sees them', () => {
   it('a row key matches by name, alias or table-qualified name', () => {
      const fields = [field({ name: 'id', table: 'Users', tableAlias: 'u' }), field({ name: 'total', alias: 'tot', type: 'DECIMAL' })];
      expect(fieldForKey(fields, 'tot')?.type).toBe('DECIMAL');
      expect(fieldForKey(fields, 'users.id')?.name).toBe('id');
      expect(fieldForKey(fields, 'u.id')?.name).toBe('id');
      expect(fieldForKey(fields, 'nope')).toBeUndefined();
   });

   it('an alias comes before the column with the same name', () => {
      const fields = [field({ name: 'a', alias: 'b', table: 't' }), field({ name: 'b', alias: 'a', table: 't' })];
      expect(fieldForKey(fields, 't.b')?.name).toBe('a');
      expect(fieldForKey(fields, 't.a')?.name).toBe('b');
   });

   it('columns are named as the grid headers, the row key kept to read the cells', () => {
      const r = result(
         [field({ name: 'payment_date', table: 'payment', type: 'TIMESTAMP' }), field({ name: 'amount', alias: 'tot', table: 'payment', type: 'NUMERIC' })],
         [{ 'payment.payment_date': '2022-01-01', 'payment.tot': 1, _antares_id: 'r1' }]
      );
      expect(chartFields(r)).toEqual([
         { name: 'payment_date', key: 'payment.payment_date', type: 'TIMESTAMP' },
         { name: 'tot', key: 'payment.tot', type: 'NUMERIC' }
      ]);
   });

   it('a header shared by several columns: those columns keep their row key as name', () => {
      const r = result([field({ name: 'id', table: 'a' }), field({ name: 'id', table: 'b', type: 'VARCHAR' })], [{ 'a.id': 1, 'b.id': 'x', _antares_id: 'r1' }]);
      expect(chartFields(r)).toEqual([{ name: 'a.id', key: 'a.id', type: 'INT' }, { name: 'b.id', key: 'b.id', type: 'VARCHAR' }]);
   });

   it('rows keyed by the chart names', () => {
      const r = result([field({ name: 'd', table: 't' }), field({ name: 'n', table: 't' })], [{ 't.d': 'x', 't.n': 1, _antares_id: 'r1' }]);
      expect(chartRows(r, chartFields(r))).toEqual([{ d: 'x', n: 1 }]);
   });

   it('rows already keyed by the names are not copied', () => {
      const r = result([field({ name: 'd' })], [{ d: 'x' }]);
      expect(chartRows(r, chartFields(r))).toBe(r.rows);
   });

   it('no rows → the field names', () => {
      expect(chartFields(result([field({ name: 'n', alias: 'm' })], []))).toEqual([{ name: 'm', key: 'm', type: 'INT' }]);
   });
});
