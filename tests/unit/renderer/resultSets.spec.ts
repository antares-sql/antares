import { QueryResult } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { shownResultSets } from '@/libs/resultSets';

const result = (rows: unknown, fields: unknown) => ({ rows, fields, keys: [], report: null, duration: 1 }) as unknown as QueryResult;
const id = { name: 'id' };

describe('shownResultSets', () => {
   it('keeps a query without rows, for its column headers', () => {
      const empty = result([], [id]);
      expect(shownResultSets([empty])).toEqual([empty]);
   });

   it('leaves out the statements without columns, whatever the engine returns for them', () => {
      const select = result([{ id: 1 }], [id]);
      expect(shownResultSets([
         result([], []), // PostgreSQL, SQL Server, DuckDB
         result(false, []), // MySQL, SQLite
         result([], undefined), // Firebird
         select
      ])).toEqual([select]);
   });
});
