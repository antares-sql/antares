import { ConnectionParams } from 'common/interfaces/antares';
import { attachableConnections, attachedNameOf, canBeAttached, lostDatabases, resolveAttachedSource, takenNames } from 'common/libs/attachedDatabases';
import { describe, expect, it } from 'vitest';

import { attachedSchemaNames, attachFile, attachServer, checkAttachedName, isSystemSchema, serverCount } from '../../src/main/libs/db/engines/duckdb/DuckDBAttached';
import { DuckDBDialect } from '../../src/main/libs/db/engines/duckdb/DuckDBDialect';

const connection = (fields: Partial<ConnectionParams>) => ({ uid: 'C:1', client: 'pg', host: 'db', port: 5432, user: 'me', password: 'it\'s', ...fields }) as ConnectionParams;

describe('attached databases', () => {
   it('connections that can be attached', () => {
      const connections = [connection({}), connection({ uid: 'C:2', client: 'mssql' }), connection({ uid: 'C:3', client: 'sqlite', databasePath: '/a.db' })];
      expect(attachableConnections({ attachDatabases: ['pg', 'sqlite'] }, connections, 'C:3').map(({ uid }) => uid)).toEqual(['C:1']);
      expect(attachableConnections({}, connections, 'C:9')).toEqual([]);
      for (const fields of [{ ssh: true }, { ask: true }, { connString: 'postgres://x' }, { databasePath: ':memory:' }])
         expect(canBeAttached(connection(fields))).toBe(false);
   });

   it('what to attach comes from the saved connection', () => {
      const pg = connection({});
      expect(resolveAttachedSource({ name: 'a', file: '/x.db' }, [])).toEqual({ name: 'a', file: '/x.db' });
      expect(resolveAttachedSource({ name: 'a', connection: 'C:1' }, [pg])).toEqual({ name: 'a', connection: pg });
      expect(resolveAttachedSource({ name: 'a', connection: 'C:1' }, [connection({ client: 'sqlite', databasePath: '/y.db' })])).toEqual({ name: 'a', file: '/y.db' });
      expect(resolveAttachedSource({ name: 'a', connection: 'C:1' }, [])).toBeNull();
      expect(resolveAttachedSource({ name: 'a', connection: 'C:1' }, [connection({ ssh: true })])).toBeNull();
   });

   it('proposes names that need no quotes and are free', () => {
      expect(attachedNameOf('Docker PostgreSQL', [])).toBe('docker_postgresql');
      expect(attachedNameOf('C:\\data\\Vendite 2026.duckdb', [])).toBe('vendite_2026');
      expect(attachedNameOf('/tmp/2026.sqlite3', [])).toBe('db_2026');
      expect(attachedNameOf('---', [])).toBe('db');
      expect(attachedNameOf('Shop', ['SHOP', 'shop_2'])).toBe('shop_3');
   });

   it('names already used: the connected database, its schemas and the attached ones', () => {
      const structure = [{ name: 'sales' }, { name: 'a.public', attached: { name: 'a', type: 'postgres' } }];
      const taken = takenNames('C:\\data\\shop.duckdb', structure, [{ name: 'a' }]);
      expect(taken).toEqual(expect.arrayContaining(['shop', 'sales', 'a', 'main']));
      expect(taken).not.toContain('a.public');
      expect(takenNames(':memory:', [], [])).toContain('memory');
   });

   it('tells the databases not attached anymore', () => {
      const of = (...names: string[]) => [{ name: 'main' }, ...names.map(name => ({ name, attached: { name: name.split('.')[0], type: 'postgres' } }))];
      expect(lostDatabases(of('a.x', 'a.y', 'b.x'), of('b.x'))).toEqual(['a']);
      expect(lostDatabases(of(), of('b.x'))).toEqual([]);
   });
});

describe('databases attached to duckdb', () => {
   const dialect = new DuckDBDialect();

   it('schema names in the app never hide the ones of the connected database', () => {
      const refs = [{ catalog: 'shop', schema: 'main' }, { catalog: 'shop', schema: 'sales' }, { catalog: 'pg', schema: 'public' }];
      expect([...attachedSchemaNames(refs, ['main']).keys()]).toEqual(['shop', 'shop.sales', 'pg.public']);
      expect([...attachedSchemaNames(refs, ['main', 'shop', 'pg.public']).keys()]).toEqual(['shop.main', 'shop.sales']);
   });

   it('references have the name of the database where it is needed', () => {
      const other = new DuckDBDialect();
      other.catalog = 'local';
      other.attachedSchemas = attachedSchemaNames([{ catalog: 'shop', schema: 'main' }, { catalog: 'shop', schema: 'sales' }], ['main', 'sales']);
      expect(other.objectRef('sales', 't')).toBe('"sales"."t"');
      expect(other.objectRef('shop', 't')).toBe('"shop"."main"."t"');
      expect(other.objectRef('shop.sales', 't')).toBe('"shop"."sales"."t"');
      expect(other.objectRef('local', 't')).toBe('"local"."local"."t"');
   });

   it('refuses ambiguous names', () => {
      expect(() => checkAttachedName('Shop', ['shop'])).toThrow(/already/);
      expect(() => checkAttachedName('', [])).toThrow();
      expect(() => checkAttachedName('other', ['shop'])).not.toThrow();
   });

   it('servers: credentials only in the secret, certificates where the engine wants them', () => {
      const pg = attachServer(dialect, 'a"b', connection({ ssl: true, untrustedConnection: false, ca: 'C:\\my certs\\it\'s.pem' }));
      expect(pg.createSecret).toBe('CREATE OR REPLACE TEMPORARY SECRET "antares_a""b" (TYPE postgres, HOST \'db\', PORT \'5432\', USER \'me\', PASSWORD \'it\'\'s\', DATABASE \'postgres\')');
      expect(pg.attach).toBe('ATTACH \'connect_timeout=10 sslmode=\'\'verify-full\'\' sslrootcert=\'\'C:\\\\my certs\\\\it\\\'\'s.pem\'\'\' AS "a""b" (TYPE postgres, READ_ONLY, SECRET "antares_a""b")');
      expect(attachServer(dialect, 'x', connection({ ssl: true, untrustedConnection: true })).attach).toContain('sslmode=\'\'require\'\'\'');

      const mysql = attachServer(dialect, 'x', connection({ client: 'maria', ssl: true, untrustedConnection: true, password: '', ca: '/ca.pem' }));
      expect(mysql.createSecret).toBe('CREATE OR REPLACE TEMPORARY SECRET "antares_x" (TYPE mysql, HOST \'db\', PORT \'5432\', USER \'me\', DATABASE \'information_schema\', SSL_MODE \'required\', SSL_CA \'/ca.pem\')');
      expect(mysql.attach).toBe('ATTACH \'connect_timeout=10\' AS "x" (TYPE mysql, READ_ONLY, SECRET "antares_x")');
      expect(attachServer(dialect, 'x', connection({ client: 'mysql', ssl: true, skipHostNameCheck: true })).createSecret).toContain('SSL_MODE \'verify_ca\'');
      expect(attachServer(dialect, 'x', connection({ ssl: true, skipHostNameCheck: true, ca: '/ca.pem' })).attach).toContain('sslmode=\'\'verify-ca\'\' sslrootcert=\'\'/ca.pem\'\'');
      // libpq refuses verify-ca with the authorities of the system
      expect(attachServer(dialect, 'x', connection({ ssl: true, skipHostNameCheck: true })).attach).toContain('sslmode=\'\'verify-full\'\' sslrootcert=\'\'system\'\'');
   });

   it('servers reached through a local socket', () => {
      const deps = { home: '/home/me', exists: () => true, isSandboxed: false };
      const mysql = attachServer(dialect, 'x', connection({ client: 'mysql', host: '/run/mysqld/mysqld.sock', ssl: true, password: '' }), deps);
      expect(mysql.createSecret).toBe('CREATE OR REPLACE TEMPORARY SECRET "antares_x" (TYPE mysql, HOST \'localhost\', SOCKET \'/run/mysqld/mysqld.sock\', USER \'me\', DATABASE \'information_schema\')');

      const pipe = attachServer(dialect, 'x', connection({ client: 'mysql', host: '\\\\.\\pipe\\MySQL', password: '' }), deps);
      expect(pipe.createSecret).toContain('HOST \'.\', SOCKET \'MySQL\'');

      const pg = attachServer(dialect, 'x', connection({ host: '/var/run/postgresql', ssl: true, password: '' }), deps);
      expect(pg.createSecret).toBe('CREATE OR REPLACE TEMPORARY SECRET "antares_x" (TYPE postgres, HOST \'/var/run/postgresql\', PORT \'5432\', USER \'me\', PASSWORD \'\', DATABASE \'postgres\')');
      expect(pg.attach).not.toContain('sslmode');
   });

   it('the variables of psql are not used instead of the connection', () => {
      const attach = (fields: Partial<ConnectionParams>, env: NodeJS.ProcessEnv) => attachServer(dialect, 'x', connection(fields), undefined, env);

      // Nothing more in the string, that is shown in the errors, when there is nothing to cancel
      expect(attach({}, { PATH: '/bin' }).attach).toContain('ATTACH \'connect_timeout=10\' AS');
      expect(attach({}, { PGHOSTADDR: '10.0.0.1', PGOPTIONS: '-c search_path=x', PGSSLMODE: 'require' }).attach)
         .toContain('ATTACH \'connect_timeout=10 hostaddr=\'\'\'\' options=\'\'\'\' sslmode=\'\'prefer\'\'\' AS');
      // What the connection says wins
      expect(attach({ ssl: true, ca: '/ca.pem' }, { PGSSLMODE: 'disable', PGSSLROOTCERT: '/other.pem', PGSSLCERT: '/other.crt' }).attach)
         .toContain('ATTACH \'connect_timeout=10 sslmode=\'\'verify-full\'\' sslcert=\'\'\'\' sslrootcert=\'\'/ca.pem\'\'\' AS');
   });

   it('refuses MYSQL_PWD instead of a missing password', () => {
      const attach = (password: string) => attachServer(dialect, 'x', connection({ client: 'mysql', password }), undefined, { MYSQL_PWD: 'other' });
      expect(() => attach('')).toThrow(/MYSQL_PWD/);
      expect(() => attach('mine')).not.toThrow();
   });

   it('the empty fields are told too, or the libraries would take them from the environment', () => {
      for (const client of ['pg', 'mysql'] as const) {
         const { createSecret } = attachServer(dialect, 'x', connection({ client, host: '', user: '', password: '' }));
         expect(createSecret).toContain('HOST \'localhost\'');
         expect(createSecret).toMatch(/USER '[^']+'/);
      }
      expect(attachServer(dialect, 'x', connection({ password: '' })).createSecret).toContain('PASSWORD \'\'');
   });

   it('files are attached to read only, counts run on the server', () => {
      expect(attachFile(dialect, 'x', '/it\'s.db')).toBe('ATTACH \'/it\'\'s.db\' AS "x" (READ_ONLY)');
      expect(serverCount(dialect, 'mysql', { catalog: 'm', schema: 'a`b' }, 't')).toBe('SELECT * FROM mysql_query(\'m\', \'SELECT COUNT(*) AS count FROM `a``b`.`t`\')');
      expect(serverCount(dialect, 'postgres', { catalog: 'p', schema: 'it\'s' }, 't')).toBe('SELECT * FROM postgres_query(\'p\', \'SELECT COUNT(*) AS count FROM "it\'\'s"."t"\')');
   });

   it('hides the schemas of the servers', () => {
      expect(isSystemSchema('postgres', 'pg_toast_temp_1')).toBe(true);
      expect(isSystemSchema('postgres', 'public')).toBe(false);
      expect(isSystemSchema('mysql', 'sys')).toBe(true);
      expect(isSystemSchema('duckdb', 'sys')).toBe(false);
   });
});
