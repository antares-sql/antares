/**
 * Clients on older servers: catalog columns and functions missing there are not queried.
 */
import { describe, expect, it, vi } from 'vitest';

import { DdlGenerator } from '../../../src/main/libs/db/core/DdlGenerator';
import { offlineClient } from '../../helpers/offlineClient';

class TestDdl extends DdlGenerator {}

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

describe('server version of the connection', () => {
   it('is a property of the client, shared with its DDL builder', async () => {
      const client = offlineClient('mssql');
      vi.spyOn(client, 'getVersion').mockResolvedValue({ number: '12.0.2000.8', name: 'Microsoft SQL Azure', arch: '', os: '', featuresVersion: '999' });

      expect(client.serverVersion).toBeUndefined();
      expect(client.isServerVersionInRange({ minVersion: '17' })).toBe(false);

      await client.loadServerVersion();

      expect(client.serverVersion.number).toBe('12.0.2000.8');
      expect(client._ddl.serverVersion).toBe('999');
      expect(client.isServerVersionInRange({ minVersion: '17' })).toBe(true);
      expect(client.isServerVersionInRange({})).toBe(true);
   });

   it('picks the type definition of the server version', async () => {
      const client = offlineClient('mysql');
      // A type defined differently by version (own catalog: the engine ones are shared)
      client._ddl = new TestDdl([{
         group: 'test',
         types: [
            { name: 'IT_TYPE', length: true, scale: false, collation: false, unsigned: false, zerofill: false, maxVersion: '9' },
            { name: 'IT_TYPE', length: false, scale: false, collation: false, unsigned: false, zerofill: false, minVersion: '9' }
         ]
      }]);
      const getVersion = vi.spyOn(client, 'getVersion');

      // Unknown version: the first definition
      expect(client.getTypeInfo('it_type').length).toBe(true);

      getVersion.mockResolvedValue({ number: '8.4.3', name: 'MySQL', arch: '', os: '' });
      await client.loadServerVersion();
      expect(client.getTypeInfo('it_type').length).toBe(true);

      getVersion.mockResolvedValue({ number: '9.1.0', name: 'MySQL', arch: '', os: '' });
      await client.loadServerVersion();
      expect(client.getTypeInfo('it_type').length).toBe(false);
   });
});

describe('MySQL connection to the other engine', () => {
   it.each([
      ['mysql', { number: '11.4.3', name: 'mariadb.org binary distribution', arch: '', os: '', flavor: 'maria' }, 'maria', false],
      ['maria', { number: '8.4.3', name: 'MySQL Community Server - GPL', arch: '', os: '' }, 'mysql', true],
      ['mysql', { number: '8.4.3', name: 'Source distribution', arch: '', os: '' }, 'mysql', true]
   ] as const)('%s connected to %j becomes %s', async (code, server, expected, castsJson) => {
      const client = offlineClient(code);
      vi.spyOn(client, 'getVersion').mockResolvedValue(server);

      await client.loadServerVersion();

      expect(client._client).toBe(expected);
      // MariaDB compares JSON as a string
      expect(client.dialect.jsonEquals({ a: 1 }).includes('CAST')).toBe(castsJson);
   });
});
