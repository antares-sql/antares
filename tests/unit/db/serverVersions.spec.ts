/**
 * Clients on older servers: catalog columns and functions missing there are not queried.
 */
import { describe, expect, it, vi } from 'vitest';

import { offlineClient } from '../../helpers/offlineClient';

/** Serves raw() with the first handler whose pattern matches the SQL, records the queries */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fakeRaw = (client: any, handlers: [RegExp, unknown[]][]) => {
   const queries: string[] = [];
   vi.spyOn(client, 'raw').mockImplementation(async (sql: string) => {
      queries.push(sql.replace(/\s+/g, ' ').trim());
      const handler = handlers.find(([pattern]) => pattern.test(sql));
      return { rows: handler ? handler[1] : [] };
   });
   return queries;
};

describe('Firebird procedures', () => {
   const procedure = { NAME: 'GET_PRODUCT ', COMMENT: null as string, DEFINER: 'SYSDBA', SOURCE: 'BEGIN END', SECURITY: false };

   it.each([
      ['Firebird 3 (no RDB$SQL_SECURITY)', 0, 'NULL AS SECURITY', 'DEFINER'],
      ['Firebird 4+', 1, 'RDB$SQL_SECURITY AS SECURITY', 'INVOKER']
   ])('%s', async (_name, found, column, security) => {
      const client = offlineClient('firebird');
      const queries = fakeRaw(client, [
         [/RDB\$RELATION_FIELDS/, [{ FOUND: found }]],
         [/FROM RDB\$PROCEDURES/, [{ ...procedure, SECURITY: found ? false : null }]]
      ]);

      const info = await client.getRoutineInformations({ schema: null, routine: 'GET_PRODUCT' });
      await client.getRoutineInformations({ schema: null, routine: 'GET_PRODUCT' });

      expect(queries.find(sql => sql.includes('FROM RDB$PROCEDURES'))).toContain(column);
      expect(info.security).toBe(security);
      // Checked once per client
      expect(queries.filter(sql => sql.includes('RDB$RELATION_FIELDS'))).toHaveLength(1);
   });
});
