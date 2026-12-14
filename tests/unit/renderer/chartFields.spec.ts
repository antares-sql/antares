import { describe, expect, it } from 'vitest';

import { QueryResult, TableField } from '../../../src/common/interfaces/antares';
import { chartFields, fieldForKey } from '../../../src/renderer/libs/charts/chartFields';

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

   it('columns are the row keys (as in the grid), typed from the fields', () => {
      const r = result([field({ name: 'id', table: 'a' }), field({ name: 'id', table: 'b', type: 'VARCHAR' })], [{ 'a.id': 1, 'b.id': 'x', _antares_id: 'r1' }]);
      expect(chartFields(r)).toEqual([{ name: 'a.id', type: 'INT' }, { name: 'b.id', type: 'VARCHAR' }]);
   });

   it('no rows → the field names', () => {
      expect(chartFields(result([field({ name: 'n', alias: 'm' })], []))).toEqual([{ name: 'm', type: 'INT' }]);
   });
});
