import { ConnectionParams } from 'common/interfaces/antares';
import * as os from 'os';

import { SocketDeps, socketParams } from '../../core/socketParams';
import { DuckDBDialect, SchemaRef } from './DuckDBDialect';

/** Seconds: without it an unreachable server would block for minutes */
const CONNECT_TIMEOUT = 10;

/** Databases read through a server, with the schemas that are not of the user */
const SERVER_SYSTEM_SCHEMAS: Record<string, RegExp> = {
   postgres: /^(?:pg_catalog|information_schema|pg_toast.*|pg_temp.*)$/,
   mysql: /^(?:information_schema|performance_schema|mysql|sys)$/i
};

const RESERVED_NAMES = ['main', 'temp', 'system', 'pg_catalog', 'information_schema'];

export const isServerType = (type: string) => type in SERVER_SYSTEM_SCHEMAS;

export const isSystemSchema = (type: string, schema: string) => !!SERVER_SYSTEM_SCHEMAS[type]?.test(schema);

/** Tables SQLite keeps for itself */
export const isSystemTable = (type: string, table: string) => type === 'sqlite' && /^sqlite_/i.test(table);

/**
 * Names the schemas of the attached databases have in the app: the one of the database for its default schema,
 * `database.schema` for the others. They never hide the schemas of the connected database.
 */
export function attachedSchemaNames (refs: SchemaRef[], localSchemas: string[]): Map<string, SchemaRef> {
   const names = new Map<string, SchemaRef>();
   const isTaken = (name: string) => names.has(name) || localSchemas.includes(name);

   for (const ref of refs) {
      const fullName = `${ref.catalog}.${ref.schema}`;
      const name = ref.schema === 'main' && !isTaken(ref.catalog) ? ref.catalog : fullName;
      if (!isTaken(name)) names.set(name, ref);
   }
   return names;
}

/** In `"a"."b"`, "a" can be a database or a schema: DuckDB refuses the references that could be both */
export function checkAttachedName (name: string, taken: string[]) {
   if (!name?.trim()) throw new Error('The attached database needs a name');
   if ([...RESERVED_NAMES, ...taken].some(other => other.toLowerCase() === name.toLowerCase()))
      throw new Error(`"${name}" is already the name of a database or of a schema: choose another one`);
}

/**
 * Variables that libpq uses for what the connection doesn't tell, and the option with the value it has without them.
 * Not here: PGSERVICE, that no option cancels (a service that exists gives only what is missing), and the formats of the session
 */
export const PG_VARIABLES: Record<string, [option: string, value: string]> = {
   PGHOSTADDR: ['hostaddr', ''],
   PGOPTIONS: ['options', ''],
   PGAPPNAME: ['application_name', 'DuckDB'],
   PGCLIENTENCODING: ['client_encoding', 'UTF8'],
   PGSSLMODE: ['sslmode', 'prefer'],
   PGREQUIRESSL: ['sslmode', 'prefer'],
   PGSSLNEGOTIATION: ['sslnegotiation', 'postgres'],
   PGSSLCERT: ['sslcert', ''],
   PGSSLKEY: ['sslkey', ''],
   PGSSLROOTCERT: ['sslrootcert', ''],
   PGSSLCERTMODE: ['sslcertmode', 'allow'],
   PGCHANNELBINDING: ['channel_binding', 'prefer'],
   PGREQUIREAUTH: ['require_auth', 'password,md5,gss,sspi,scram-sha-256,oauth,none'],
   PGREQUIREPEER: ['requirepeer', ''],
   PGGSSENCMODE: ['gssencmode', 'prefer'],
   PGTARGETSESSIONATTRS: ['target_session_attrs', 'any'],
   PGMINPROTOCOLVERSION: ['min_protocol_version', '3.0']
};

const withoutPgVariables = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(PG_VARIABLES)
   .filter(([name]) => env[name] !== undefined)
   .map(([, option]) => option));

/** User of the computer: the one the libraries use when there is none */
function localUser () {
   try {
      return os.userInfo().username;
   }
   catch (_) {
      return '';
   }
}

const withoutEmpty = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value));

/** Connection string of libpq */
const connectionString = (values: Record<string, string>) => Object.entries(values)
   .map(([key, value]) => `${key}='${value.replaceAll('\\', '\\\\').replaceAll('\'', '\\\'')}'`)
   .join(' ');

function postgresSsl ({ ssl, untrustedConnection, skipHostNameCheck, cert, key, ca }: ConnectionParams): Record<string, string> {
   if (!ssl) return {};
   return {
      // `verify-ca` is refused with the authorities of the system: any site could have a certificate of theirs
      sslmode: untrustedConnection ? 'require' : skipHostNameCheck && ca ? 'verify-ca' : 'verify-full',
      sslcert: cert,
      sslkey: key,
      // With a certificate authority `require` verifies it too
      sslrootcert: untrustedConnection ? '' : ca || 'system'
   };
}

function mysqlSsl ({ ssl, untrustedConnection, skipHostNameCheck, cert, key, ca }: ConnectionParams): Record<string, string> {
   if (!ssl) return {};
   return { SSL_MODE: untrustedConnection ? 'required' : skipHostNameCheck ? 'verify_ca' : 'verify_identity', SSL_CERT: cert, SSL_KEY: key, SSL_CA: ca };
}

/** The library of MySQL wants the socket apart from the host; of a named pipe, only the name */
const mysqlSocket = (socketPath: string) => socketPath.startsWith('\\')
   ? { HOST: '.', SOCKET: socketPath.split('\\').pop() }
   : { HOST: 'localhost', SOCKET: socketPath };

/**
 * Statements to attach the server of a saved connection. The credentials are in a secret, needed only to attach: the
 * connection string ends in the errors and in duckdb_databases().
 */
export function attachServer (dialect: DuckDBDialect, name: string, saved: ConnectionParams, socketDeps?: SocketDeps, env: NodeJS.ProcessEnv = process.env) {
   const socket = socketParams(saved, socketDeps);
   // Nothing to encrypt on a local socket
   const connection = socket ? { ...saved, ...socket, ssl: false } : saved;
   const isPostgres = connection.client === 'pg';
   const type = isPostgres ? 'postgres' : 'mysql';
   const secret = dialect.quoteIdentifier(`antares_${name}`);

   // Nothing tells the library of MySQL that there is no password: it would send the one of another server
   if (!isPostgres && !connection.password && env.MYSQL_PWD)
      throw new Error('The connection has no password, and the one of the environment variable MYSQL_PWD would be used: write the password in the connection, or start Antares without the variable');

   // An empty field must be told, or the libraries take it from the environment (PGHOST, PGPASSWORD, MYSQL_HOST...)
   const options = Object.entries({
      ...(socket?.socketPath
         ? mysqlSocket(socket.socketPath)
         : { HOST: connection.host || 'localhost', PORT: String(+connection.port) }),
      USER: connection.user || localUser(),
      PASSWORD: connection.password,
      // Without a database every function would fail on a connection that uses a MySQL schema: this one is always there
      ...(isPostgres ? { DATABASE: connection.database || 'postgres' } : { DATABASE: 'information_schema', ...mysqlSsl(connection) })
   })
      .filter(([key, value]) => value || (isPostgres && key === 'PASSWORD'))
      .map(([key, value]) => `, ${key} ${dialect.quoteString(value ?? '')}`)
      .join('');

   const pgOptions = isPostgres ? { ...withoutPgVariables(env), ...withoutEmpty(postgresSsl(connection)) } : {};
   const path = `connect_timeout=${CONNECT_TIMEOUT} ${connectionString(pgOptions)}`.trim();

   return {
      createSecret: `CREATE OR REPLACE TEMPORARY SECRET ${secret} (TYPE ${type}${options})`,
      attach: `ATTACH ${dialect.quoteString(path)} AS ${dialect.quoteIdentifier(name)} (TYPE ${type}, READ_ONLY, SECRET ${secret})`,
      dropSecret: `DROP TEMPORARY SECRET IF EXISTS ${secret}`
   };
}

export const attachFile = (dialect: DuckDBDialect, name: string, file: string) =>
   `ATTACH ${dialect.quoteString(file)} AS ${dialect.quoteIdentifier(name)} (READ_ONLY)`;

/** Runs a query on the server itself, instead of reading its tables from there */
export const serverQuery = (dialect: DuckDBDialect, type: string, name: string, sql: string) =>
   `SELECT * FROM ${type}_query(${dialect.quoteString(name)}, ${dialect.quoteString(sql)})`;

/** Counting the rows here would read them all from the server */
export function serverCount (dialect: DuckDBDialect, type: string, { catalog, schema }: SchemaRef, table: string) {
   const quote = (name: string) => type === 'mysql' ? `\`${name.replaceAll('`', '``')}\`` : dialect.quoteIdentifier(name);
   return serverQuery(dialect, type, catalog, `SELECT COUNT(*) AS count FROM ${quote(schema)}.${quote(table)}`);
}
