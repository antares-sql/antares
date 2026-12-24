/**
 * Columns of a table created from a file, in an engine without DuckDB: proposed from the types DuckDB reads and the
 * longest values, then edited by the user.
 */
import { describe, expect, it } from 'vitest';

import customizations from '../../../src/common/customizations';
import { columnProblems, proposeColumns } from '../../../src/renderer/libs/tableFromImport';

const preview = {
   options: null as null,
   columns: [
      { name: 'Order ID', type: 'BIGINT' },
      { name: 'price', type: 'DECIMAL(10,2)' },
      { name: 'note', type: 'VARCHAR' },
      { name: '', type: 'VARCHAR' },
      { name: 'note', type: 'VARCHAR' }
   ],
   rows: [['1', '9.90', null, 'x', 'y'], ['2', '5.00', 'second', 'z', 'w']]
};

describe('proposeColumns', () => {
   it('translates the types and keeps the names of the file, made unique', () => {
      const columns = proposeColumns(preview, { note: 900 }, customizations.pg.importTypes);
      expect(columns).toEqual([
         { fileColumn: 'Order ID', name: 'Order ID', type: 'BIGINT', length: undefined, scale: undefined, sample: '1' },
         { fileColumn: 'price', name: 'price', type: 'NUMERIC', length: 10, scale: 2, sample: '9.90' },
         { fileColumn: 'note', name: 'note', type: 'CHARACTER VARYING', length: 1000, scale: undefined, sample: 'second' },
         { fileColumn: '', name: 'column_4', type: 'CHARACTER VARYING', length: 255, scale: undefined, sample: 'x' },
         { fileColumn: 'note', name: 'note_2', type: 'CHARACTER VARYING', length: 1000, scale: undefined, sample: 'y' }
      ]);
   });
});

describe('columnProblems', () => {
   it('flags empty and repeated names, ignoring case', () => {
      const columns = proposeColumns(preview, {}, customizations.mysql.importTypes);
      expect(columnProblems(columns)).toEqual([]);
      columns[1].name = ' ';
      columns[2].name = 'ORDER ID';
      expect(columnProblems(columns)).toEqual([{ index: 1, problem: 'empty' }, { index: 2, problem: 'duplicate' }]);
   });
});
