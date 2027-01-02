import { describe, expect, it } from 'vitest';

import { ViewIndex, viewIndexesOfText, viewIndexesText } from '../../../src/main/libs/db/engines/sqlserver/viewIndexes';

const index = (values: Partial<ViewIndex>): ViewIndex => ({
   view: 'v',
   name: 'ix',
   kind: 'NONCLUSTERED',
   is_unique: false,
   is_disabled: false,
   is_padded: false,
   fill_factor: 0,
   ignore_dup_key: false,
   allow_row_locks: true,
   allow_page_locks: true,
   no_recompute: false,
   keys: '[a]',
   included: null,
   compression: null,
   space: 'PRIMARY',
   partition_column: null,
   comment: null,
   ...values
});

describe('indexes of the views of SQL Server as a text', () => {
   it('is written back as statements, whatever the names', () => {
      const text = viewIndexesText([
         index({ name: 'z', kind: 'CLUSTERED', is_unique: true }),
         index({ name: 'a;\n] INDEX [b', keys: '[x;\ny (] DESC', included: '[c]', fill_factor: 70, is_disabled: true }),
         index({ name: 'cs DISABLED', kind: 'NONCLUSTERED COLUMNSTORE', keys: null, included: '[a], [b]' })
      ]);
      expect(viewIndexesOfText('[s].[v]', text)).toEqual([
         'CREATE UNIQUE CLUSTERED INDEX [z] ON [s].[v] ([a])',
         'CREATE NONCLUSTERED INDEX [a;\n]] INDEX [b] ON [s].[v] ([x;\ny (] DESC) INCLUDE ([c]) WITH (FILLFACTOR = 70)',
         'CREATE NONCLUSTERED COLUMNSTORE INDEX [cs DISABLED] ON [s].[v] ([a], [b])',
         'ALTER INDEX [a;\n]] INDEX [b] ON [s].[v] DISABLE'
      ]);
   });

   it('is the same in any order, and where the partitions are others', () => {
      const a = index({ name: 'a', kind: 'CLUSTERED' });
      const b = index({ name: 'b' });
      const moved = index({ name: 'b', space: 'ps', partition_column: 'a', compression: 'DATA_COMPRESSION = ROW ON PARTITIONS (1)', optimize_for_sequential_key: true });
      expect(viewIndexesText([a, b])).toBe(viewIndexesText([moved, a]));
      expect(viewIndexesText([])).toBe('');
   });
});
