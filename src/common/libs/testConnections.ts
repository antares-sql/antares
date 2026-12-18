import customizations from 'common/customizations';
import { ClientCode, ConnectionParams } from 'common/interfaces/antares';
import { MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Connections to the test databases of docker/docker-compose.yml.
 * Shared by the integration tests and the debug-only "Apply debug data" setting.
 * Every value can be overridden through environment variables (ANTARES_TEST_*).
 *
 * Profile `legacy` (ANTARES_TEST_PROFILE=legacy): the oldest supported servers of docker/docker-compose.legacy.yml,
 * local only (not run in CI). Same credentials, other ports, no SSH server.
 */
type Env = Record<string, string | undefined>;

export type TestEngineName = 'mysql' | 'maria' | 'pg' | 'firebird' | 'mssql';
export type TestProfile = 'current' | 'legacy';

const PORTS: Record<TestProfile, Record<TestEngineName, number>> = {
   current: { mysql: 33306, maria: 33307, pg: 55432, firebird: 33050, mssql: 31433 },
   legacy: { mysql: 33316, maria: 33317, pg: 55442, firebird: 33051, mssql: 31434 }
};

/** Server versions of docker/docker-compose.legacy.yml, shown in the debug connection names */
export const LEGACY_VERSIONS: Record<TestEngineName, string> = {
   mysql: '5.7',
   maria: '10.3',
   pg: '11',
   firebird: '3',
   mssql: '2017'
};

export function getTestProfile (env: Env = process.env): TestProfile {
   return env.ANTARES_TEST_PROFILE === 'legacy' ? 'legacy' : 'current';
}

export interface TestDatabase {
   client: ClientCode;
   label: string;
   host: string;
   port: number;
   user: string;
   password: string;
   database?: string;
   /** Host and port of the database as seen from the `ssh` service */
   remote: [string, number];
}

export interface TestSsh {
   host: string;
   port: number;
   username: string;
   password: string;
}

/**
 * Test databases of a profile (default: ANTARES_TEST_PROFILE).
 * Port overrides (ANTARES_TEST_*_PORT) apply only to the profile selected by the environment.
 */
export function getTestDatabases (env: Env = process.env, profile: TestProfile = getTestProfile(env)): Record<TestEngineName, TestDatabase> {
   const get = (key: string, fallback: string) => env[key] ?? fallback;
   const host = get('ANTARES_TEST_HOST', '127.0.0.1');
   const password = get('ANTARES_TEST_PASSWORD', 'antares');
   const ports = PORTS[profile];
   const port = (key: string, engine: TestEngineName) => profile === getTestProfile(env)
      ? +get(key, String(ports[engine]))
      : ports[engine];

   return {
      mysql: {
         client: 'mysql',
         label: 'MySQL',
         host,
         port: port('ANTARES_TEST_MYSQL_PORT', 'mysql'),
         user: 'root',
         password,
         remote: ['mysql', 3306]
      },
      maria: {
         client: 'maria',
         label: 'MariaDB',
         host,
         port: port('ANTARES_TEST_MARIADB_PORT', 'maria'),
         user: 'root',
         password,
         remote: ['mariadb', 3306]
      },
      pg: {
         client: 'pg',
         label: 'PostgreSQL',
         host,
         port: port('ANTARES_TEST_PG_PORT', 'pg'),
         user: 'postgres',
         password,
         database: 'antares_test',
         remote: ['postgres', 5432]
      },
      firebird: {
         client: 'firebird',
         label: 'Firebird',
         host,
         port: port('ANTARES_TEST_FIREBIRD_PORT', 'firebird'),
         user: 'SYSDBA',
         password,
         database: '/var/lib/firebird/data/antares_test.fdb',
         remote: ['firebird', 3050]
      },
      mssql: {
         client: 'mssql',
         label: 'SQL Server',
         host,
         port: port('ANTARES_TEST_SQLSERVER_PORT', 'mssql'),
         user: 'sa',
         // The SQL Server password policy refuses the shared test password
         password: get('ANTARES_TEST_SQLSERVER_PASSWORD', 'Antares_Test1!'),
         database: 'antares_test',
         remote: ['sqlserver', 1433]
      }
   };
}

export function getTestSsh (env: Env = process.env): TestSsh {
   const get = (key: string, fallback: string) => env[key] ?? fallback;
   return {
      host: get('ANTARES_TEST_HOST', '127.0.0.1'),
      port: +get('ANTARES_TEST_SSH_PORT', '33022'),
      username: 'antares',
      password: 'antares'
   };
}

/**
 * Folder of the SQLite sample databases, filled by `npm run test:db:samples`.
 * Relative to the working directory, that is the repository root both in development and in tests.
 */
export function getSampleSqliteDir (env: Env = process.env): string {
   return env.ANTARES_TEST_SQLITE_DIR ?? path.resolve('docker', 'samples', 'sqlite');
}

/** Folder of the DuckDB sample databases and of the data files in `files`, created by `npm run test:db:samples` */
export function getSampleDuckdbDir (env: Env = process.env): string {
   return env.ANTARES_TEST_DUCKDB_DIR ?? path.resolve('docker', 'samples', 'duckdb');
}

/** Files of a folder with an extension (sorted), empty if the samples were not loaded */
function sampleFiles (dir: string, extension: string): string[] {
   try {
      return fs.readdirSync(dir)
         .filter(file => file.endsWith(extension))
         .sort()
         .map(file => path.join(dir, file));
   }
   catch {
      return [];
   }
}

export const getSampleSqliteFiles = (env: Env = process.env): string[] => sampleFiles(getSampleSqliteDir(env), '.db');

export const getSampleDuckdbFiles = (env: Env = process.env): string[] => sampleFiles(getSampleDuckdbDir(env), '.duckdb');

/** SQL Server sample databases, created by `npm run test:db:samples` */
export const SAMPLE_SQLSERVER_DATABASES = ['Northwind', 'pubs', 'AdventureWorksLT'];

/** Firebird sample database in the docker container, created by `npm run test:db:samples` */
export function getSampleFirebirdDatabase (): string {
   return '/var/lib/firebird/data/samples.fdb';
}

/** Fixed prefix: debug connections are recognized (and replaced) by uid */
export const DEBUG_CONNECTION_PREFIX = 'CDEBUG';
export const DEBUG_FOLDER_UID = 'FDEBUG';
export const DEBUG_FILES_FOLDER_UID = 'FDEBUGFILES';
export const DEBUG_LEGACY_FOLDER_UID = 'FDEBUGLEGACY';

export interface DebugFolder {
   uid: string;
   name: string;
   color: string;
   connections: ConnectionParams[];
}

const baseConnection = (): Omit<ConnectionParams, 'uid' | 'client' | 'host' | 'port' | 'user' | 'password'> => ({
   ask: false,
   readonly: false,
   singleConnectionMode: false,
   showTableSize: false,
   ssl: false,
   cert: '',
   key: '',
   ca: '',
   ciphers: '',
   untrustedConnection: false,
   ssh: false,
   sshHost: '',
   sshUser: '',
   sshPass: '',
   sshPassphrase: null,
   sshKey: '',
   sshPort: 22,
   sshKeepAliveInterval: 1800
});

/**
 * Debug connections by sidebar folder: the docker test databases (direct, through the SSH server and
 * one per sample database, see scripts/sampleDatabases.js), the sample files (none if not loaded)
 * and the legacy servers (docker-compose.legacy.yml)
 */
export function getDebugFolders (env: Env = process.env): DebugFolder[] {
   return [
      { uid: DEBUG_FOLDER_UID, name: 'Docker test DBs', color: '#2496ED', connections: getCurrentDebugConnections(env) },
      { uid: DEBUG_FILES_FOLDER_UID, name: 'Local file DBs', color: '#2E9E6B', connections: getFileDebugConnections(env) },
      { uid: DEBUG_LEGACY_FOLDER_UID, name: 'Docker legacy DBs', color: '#8E8E8E', connections: getLegacyDebugConnections(env) }
   ];
}

export function getDebugConnections (env: Env = process.env): ConnectionParams[] {
   return getDebugFolders(env).flatMap(folder => folder.connections);
}

/** Direct connections only: the legacy compose has no SSH server and no samples */
function getLegacyDebugConnections (env: Env): ConnectionParams[] {
   return (Object.entries(getTestDatabases(env, 'legacy')) as [TestEngineName, TestDatabase][]).map(([engine, db]) => ({
      ...baseConnection(),
      uid: `${DEBUG_CONNECTION_PREFIX}LEGACY${engine.toUpperCase()}`,
      name: `Docker ${db.label} ${LEGACY_VERSIONS[engine]}`,
      client: db.client,
      host: db.host,
      port: db.port,
      user: db.user,
      password: db.password,
      database: db.database
   }));
}

function getCurrentDebugConnections (env: Env): ConnectionParams[] {
   const databases = getTestDatabases(env, 'current');
   const ssh = getTestSsh(env);
   const connections: ConnectionParams[] = [];

   for (const [engine, db] of Object.entries(databases) as [TestEngineName, TestDatabase][]) {
      const common = {
         ...baseConnection(),
         client: db.client,
         user: db.user,
         password: db.password,
         database: db.database
      };

      connections.push({
         ...common,
         uid: `${DEBUG_CONNECTION_PREFIX}${engine.toUpperCase()}`,
         name: `Docker ${db.label}`,
         host: db.host,
         port: db.port
      });

      if (customizations[db.client].sshConnection) {
         connections.push({
            ...common,
            uid: `${DEBUG_CONNECTION_PREFIX}${engine.toUpperCase()}SSH`,
            name: `Docker ${db.label} (SSH)`,
            host: db.remote[0],
            port: db.remote[1],
            ssh: true,
            sshHost: ssh.host,
            sshPort: ssh.port,
            sshUser: ssh.username,
            sshPass: ssh.password
         });
      }

      // Engines without schemas get their samples as databases of their own (see scripts/sampleDatabases.js),
      // listed right after the engine's own connections
      if (engine === 'firebird') {
         connections.push({
            ...common,
            uid: `${DEBUG_CONNECTION_PREFIX}FIREBIRDSAMPLES`,
            name: `Docker ${db.label} samples`,
            host: db.host,
            port: db.port,
            database: getSampleFirebirdDatabase()
         });
      }
      else if (engine === 'mssql') {
         for (const database of SAMPLE_SQLSERVER_DATABASES) {
            connections.push({
               ...common,
               uid: `${DEBUG_CONNECTION_PREFIX}MSSQL${database.toUpperCase()}`,
               name: `Docker ${db.label} ${database}`,
               host: db.host,
               port: db.port,
               database
            });
         }
      }
   }

   return connections;
}

/** SQLite and DuckDB samples: they need no server */
function getFileDebugConnections (env: Env): ConnectionParams[] {
   const toConnection = (client: ClientCode, label: string, name: string, databasePath: string): ConnectionParams => ({
      ...baseConnection(),
      uid: `${DEBUG_CONNECTION_PREFIX}${client.toUpperCase()}${name.toUpperCase().replace(/[^A-Z0-9]/g, '')}`,
      name: `${label} ${name}`,
      client,
      host: '127.0.0.1',
      port: null,
      user: '',
      password: '',
      databasePath
   });

   const duckdbFiles = getSampleDuckdbFiles(env);
   return [
      ...getSampleSqliteFiles(env).map(file => toConnection('sqlite', 'SQLite', path.basename(file, '.db'), file)),
      ...duckdbFiles.map(file => toConnection('duckdb', 'DuckDB', path.basename(file, '.duckdb'), file)),
      // To query the data files
      ...(duckdbFiles.length ? [toConnection('duckdb', 'DuckDB', 'in memory', MEMORY_DATABASE)] : [])
   ];
}
