import { DEBUG_CONNECTION_PREFIX, getDebugConnections, getDebugFolders, getTestDatabases } from 'common/libs/testConnections';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';

const missing = path.join(os.tmpdir(), 'antares-no-samples');
const noSamples = { ANTARES_TEST_SQLITE_DIR: missing, ANTARES_TEST_DUCKDB_DIR: missing };

describe('getDebugConnections', () => {
   it('creates a direct connection per engine and an SSH one only where SSH is supported, samples next to their engine', () => {
      const uids = getDebugConnections(noSamples).map(c => c.uid);

      expect(uids).toEqual([
         'CDEBUGMYSQL', 'CDEBUGMYSQLSSH',
         'CDEBUGMARIA', 'CDEBUGMARIASSH',
         'CDEBUGPG', 'CDEBUGPGSSH',
         'CDEBUGFIREBIRD', 'CDEBUGFIREBIRDSAMPLES',
         'CDEBUGMSSQL', 'CDEBUGMSSQLSSH',
         'CDEBUGMSSQLNORTHWIND', 'CDEBUGMSSQLPUBS', 'CDEBUGMSSQLADVENTUREWORKSLT',
         'CDEBUGLEGACYMYSQL', 'CDEBUGLEGACYMARIA', 'CDEBUGLEGACYPG', 'CDEBUGLEGACYFIREBIRD', 'CDEBUGLEGACYMSSQL'
      ]);
      expect(uids.every(uid => uid.startsWith(DEBUG_CONNECTION_PREFIX))).toBe(true);
   });

   it('adds the Firebird sample database (a database of its own)', () => {
      const samples = getDebugConnections(noSamples).find(c => c.uid === 'CDEBUGFIREBIRDSAMPLES');
      expect(samples).toMatchObject({ client: 'firebird', port: 33050, database: '/var/lib/firebird/data/samples.fdb', name: 'Docker Firebird samples' });
   });

   it('adds the SQL Server sample databases, with the SQL Server password', () => {
      const samples = getDebugConnections(noSamples).find(c => c.uid === 'CDEBUGMSSQLADVENTUREWORKSLT');
      expect(samples).toMatchObject({ client: 'mssql', port: 31433, user: 'sa', password: 'Antares_Test1!', database: 'AdventureWorksLT', name: 'Docker SQL Server AdventureWorksLT' });
   });

   it('uses docker-compose ports and honors env overrides', () => {
      const pg = getDebugConnections({ ...noSamples, ANTARES_TEST_PG_PORT: '6000' }).find(c => c.uid === 'CDEBUGPG');
      const pgSsh = getDebugConnections(noSamples).find(c => c.uid === 'CDEBUGPGSSH');

      expect(pg).toMatchObject({ client: 'pg', host: '127.0.0.1', port: 6000, database: 'antares_test', ssh: false });
      expect(pgSsh).toMatchObject({ host: 'postgres', port: 5432, ssh: true, sshPort: 33022, sshUser: 'antares' });
   });

   it('puts the legacy servers in a folder of their own, direct connections only', () => {
      const [current, files, legacy] = getDebugFolders(noSamples);

      expect(current.connections.some(c => c.uid.includes('LEGACY'))).toBe(false);
      expect(files.connections).toEqual([]);
      expect(legacy).toMatchObject({ uid: 'FDEBUGLEGACY', name: 'Docker legacy DBs' });
      expect(legacy.connections.map(c => [c.name, c.port, c.ssh])).toEqual([
         ['Docker MySQL 5.7', 33316, false],
         ['Docker MariaDB 10.3', 33317, false],
         ['Docker PostgreSQL 11', 55442, false],
         ['Docker Firebird 3', 33051, false],
         ['Docker SQL Server 2017', 31434, false]
      ]);
   });

   describe('file samples', () => {
      let dir: string;

      afterEach(() => {
         if (dir) fs.rmSync(dir, { recursive: true, force: true });
      });

      it('adds a connection per .db file of the samples folder', () => {
         dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-samples-'));
         for (const file of ['northwind.db', 'chinook.db', 'notes.md'])
            fs.writeFileSync(path.join(dir, file), '');

         const sqlite = getDebugConnections({ ANTARES_TEST_SQLITE_DIR: dir }).filter(c => c.client === 'sqlite');

         expect(sqlite.map(c => [c.uid, c.name, c.databasePath])).toEqual([
            ['CDEBUGSQLITECHINOOK', 'SQLite chinook', path.join(dir, 'chinook.db')],
            ['CDEBUGSQLITENORTHWIND', 'SQLite northwind', path.join(dir, 'northwind.db')]
         ]);
      });

      it('are in a folder of their own, not with the docker ones', () => {
         dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-samples-'));
         for (const file of ['chinook.db', 'showcase.duckdb'])
            fs.writeFileSync(path.join(dir, file), '');

         const [current, files] = getDebugFolders({ ANTARES_TEST_SQLITE_DIR: dir, ANTARES_TEST_DUCKDB_DIR: dir });

         expect(current.connections.some(c => c.databasePath)).toBe(false);
         expect(files).toMatchObject({ uid: 'FDEBUGFILES', name: 'Local file DBs' });
         expect(files.connections.map(c => c.name)).toEqual(['SQLite chinook', 'DuckDB showcase', 'DuckDB in memory']);
      });

      it('adds a connection per .duckdb file, and one in memory for the data files', () => {
         dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-samples-'));
         for (const file of ['showcase.duckdb', 'showcase.duckdb.wal', 'chinook.duckdb'])
            fs.writeFileSync(path.join(dir, file), '');

         const duckdb = getDebugConnections({ ...noSamples, ANTARES_TEST_DUCKDB_DIR: dir }).filter(c => c.client === 'duckdb');

         expect(duckdb.map(c => [c.uid, c.name, c.databasePath])).toEqual([
            ['CDEBUGDUCKDBCHINOOK', 'DuckDB chinook', path.join(dir, 'chinook.duckdb')],
            ['CDEBUGDUCKDBSHOWCASE', 'DuckDB showcase', path.join(dir, 'showcase.duckdb')],
            ['CDEBUGDUCKDBINMEMORY', 'DuckDB in memory', ':memory:']
         ]);
      });
   });
});

describe('getTestDatabases', () => {
   it('uses the legacy ports with ANTARES_TEST_PROFILE=legacy, port overrides only for the selected profile', () => {
      const env = { ANTARES_TEST_PROFILE: 'legacy', ANTARES_TEST_PG_PORT: '6000' };

      expect(getTestDatabases(env).mysql.port).toBe(33316);
      expect(getTestDatabases(env).pg.port).toBe(6000);
      expect(getTestDatabases(env, 'current').pg.port).toBe(55432);
      expect(getTestDatabases({}).pg.port).toBe(55432);
   });
});
