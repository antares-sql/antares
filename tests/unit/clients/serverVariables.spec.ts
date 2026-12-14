import { describe, expect, it } from 'vitest';

import { mapFirebirdConfig, mapFirebirdDatabaseInfo } from '../../../src/main/libs/db/engines/firebird/FirebirdParsers';
import { mergeMySQLVariables } from '../../../src/main/libs/db/engines/mysql/MySQLParsers';
import { mapPgSettings } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLParsers';
import { mapSQLitePragmas } from '../../../src/main/libs/db/engines/sqlite/SQLiteParsers';
import { mapSqlServerConfigurations } from '../../../src/main/libs/db/engines/sqlserver/SQLServerParsers';

describe('server variables mapping', () => {
   it('MySQL: merges global and session values, session only when it differs (session-only variables show their value)', () => {
      const result = mergeMySQLVariables(
         [{ Variable_name: 'sql_mode', Value: 'STRICT' }, { Variable_name: 'max_connections', Value: '151' }],
         [{ Variable_name: 'sql_mode', Value: '' }, { Variable_name: 'max_connections', Value: '151' }, { Variable_name: 'warning_count', Value: '0' }]
      );

      expect(result.columns).toEqual(['name', 'value', 'sessionValue']);
      expect(result.rows).toEqual([
         { name: 'max_connections', value: '151' },
         { name: 'sql_mode', value: 'STRICT', sessionValue: '' },
         { name: 'warning_count', value: '0' }
      ]);
   });

   it('MySQL: no session column when nothing differs', () => {
      const result = mergeMySQLVariables([{ Variable_name: 'a', Value: '1' }], [{ Variable_name: 'a', Value: '1' }]);
      expect(result.columns).toEqual(['name', 'value']);
   });

   it('PostgreSQL: NULLs become undefined, postmaster context requires a restart', () => {
      const result = mapPgSettings([
         { name: 'shared_buffers', setting: '16384', unit: '8kB', category: 'Resource Usage / Memory', short_desc: 'Shared memory', source: 'configuration file', boot_val: '1024', context: 'postmaster' },
         { name: 'application_name', setting: '', unit: null, category: 'Reporting and Logging', short_desc: null, source: 'client', boot_val: '', context: 'user' }
      ]);

      expect(result.columns).toEqual(['name', 'value', 'unit', 'defaultValue', 'category', 'source', 'restartRequired', 'description']);
      expect(result.rows[0]).toEqual({ name: 'shared_buffers', value: '16384', unit: '8kB', defaultValue: '1024', category: 'Resource Usage / Memory', source: 'configuration file', restartRequired: true, description: 'Shared memory' });
      expect(result.rows[1]).toEqual({ name: 'application_name', value: '', defaultValue: '', category: 'Reporting and Logging', source: 'client', restartRequired: false });
   });

   it('SQL Server: numbers become strings', () => {
      const result = mapSqlServerConfigurations([
         { name: 'max server memory (MB)', value: 2147483647, minimum: 128, maximum: 2147483647, description: 'Maximum size of server memory (MB)', is_dynamic: true }
      ]);

      expect(result.columns).toEqual(['name', 'value', 'min', 'max', 'dynamic', 'description']);
      expect(result.rows[0]).toEqual({ name: 'max server memory (MB)', value: '2147483647', min: '128', max: '2147483647', dynamic: true, description: 'Maximum size of server memory (MB)' });
   });

   it('Firebird: RDB$CONFIG rows (padded CHAR values trimmed)', () => {
      const result = mapFirebirdConfig([
         { RDB$CONFIG_NAME: 'DefaultDbCachePages  ', RDB$CONFIG_VALUE: '2048', RDB$CONFIG_DEFAULT: '2048', RDB$CONFIG_SOURCE: null },
         { RDB$CONFIG_NAME: 'ServerMode', RDB$CONFIG_VALUE: 'Super', RDB$CONFIG_DEFAULT: 'Super', RDB$CONFIG_SOURCE: 'firebird.conf' }
      ]);

      expect(result.columns).toEqual(['name', 'value', 'defaultValue', 'source']);
      expect(result.rows).toEqual([
         { name: 'DefaultDbCachePages', value: '2048', defaultValue: '2048' },
         { name: 'ServerMode', value: 'Super', defaultValue: 'Super', source: 'firebird.conf' }
      ]);
   });

   it('Firebird: MON$DATABASE fallback', () => {
      const result = mapFirebirdDatabaseInfo({ MON$PAGE_SIZE: 8192, MON$SQL_DIALECT: 3, MON$FORCED_WRITES: 1, MON$OWNER: 'SYSDBA  ', MON$READ_ONLY: 0 });

      expect(result.columns).toEqual(['name', 'value']);
      expect(result.rows).toEqual([
         { name: 'PAGE_SIZE', value: '8192' },
         { name: 'SQL_DIALECT', value: '3' },
         { name: 'FORCED_WRITES', value: '1' },
         { name: 'OWNER', value: 'SYSDBA' },
         { name: 'READ_ONLY', value: '0' }
      ]);
   });

   it('SQLite: pragma values, missing ones skipped', () => {
      const result = mapSQLitePragmas({ journal_mode: 'wal', foreign_keys: 1, busy_timeout: undefined });

      expect(result.columns).toEqual(['name', 'value']);
      expect(result.rows).toEqual([
         { name: 'journal_mode', value: 'wal' },
         { name: 'foreign_keys', value: '1' }
      ]);
   });
});
