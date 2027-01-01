/**
 * The variables of the PostgreSQL tools (PGHOST, PGPASSWORD...) are for psql: the driver reads them too, for every
 * parameter it has no value for, and the app would connect elsewhere than the connection says (#1122).
 */
import * as pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SshTunnel } from '../../../src/main/libs/db/core/SshTunnel';
import { PostgreSQLConnections, PostgreSQLParams } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLConnections';

const VARIABLES: Record<string, string> = {
   PGHOST: 'env-host',
   PGPORT: '9999',
   PGUSER: 'env-user',
   PGPASSWORD: 'env-password',
   PGDATABASE: 'env-database',
   PGOPTIONS: '-c search_path=env',
   PGAPPNAME: 'env-app',
   PGCLIENT_ENCODING: 'LATIN1',
   PGCLIENTENCODING: 'LATIN1',
   PGREPLICATION: 'database',
   PGBINARY: 'true',
   PGSSLMODE: 'require',
   PGSSLNEGOTIATION: 'direct'
};

type OpenedClient = pg.Client & { connectionParameters: Record<string, unknown> };

let opened: OpenedClient[];

const params = (extra: Partial<PostgreSQLParams> = {}) => ({
   host: 'db.example', port: 5433, user: 'me', password: 'secret', database: 'shop', schema: '', readonly: false, ...extra
}) as PostgreSQLParams;

/** What the driver would connect with, in both the ways a client is opened */
async function connectWith (extra: Partial<PostgreSQLParams>, poolSize?: number) {
   const connections = new PostgreSQLConnections(params(extra), poolSize);
   await connections.connect();
   if (poolSize) (await connections.acquire()).release();
   connections.destroy();

   expect(opened).toHaveLength(1);
   const { user, password, host, port, database, ssl, connectionParameters } = opened[0] as OpenedClient & { ssl: unknown };
   return { user, password, host, port, database, ssl, options: connectionParameters };
}

beforeEach(() => {
   opened = [];
   for (const [name, value] of Object.entries(VARIABLES)) vi.stubEnv(name, value);

   vi.spyOn(pg.Client.prototype, 'connect').mockImplementation(function (this: OpenedClient, callback?: (err: Error) => void) {
      opened.push(this);
      return callback ? callback(null) : Promise.resolve() as never;
   });
   vi.spyOn(pg.Client.prototype, 'query').mockImplementation(() => Promise.resolve({ rows: [] }) as never);
   vi.spyOn(pg.Client.prototype, 'end').mockImplementation(() => Promise.resolve() as never);
   vi.spyOn(pg.Client.prototype, 'getTransactionStatus').mockReturnValue('I');
   vi.spyOn(SshTunnel.prototype, 'open').mockResolvedValue(40000);
   vi.spyOn(SshTunnel.prototype, 'ready').mockResolvedValue(undefined);
});

afterEach(() => {
   vi.restoreAllMocks();
   vi.unstubAllEnvs();
});

describe.each([['single connection', undefined], ['pool', 2]])('PG* variables of the environment, %s', (_, poolSize) => {
   it('are not used instead of the connection', async () => {
      expect(await connectWith({}, poolSize)).toMatchObject({
         host: 'db.example', port: 5433, user: 'me', password: 'secret', database: 'shop', ssl: false
      });
   });

   it('are not used through an SSH tunnel', async () => {
      expect(await connectWith({ ssh: { host: 'bastion' } }, poolSize)).toMatchObject({
         host: '127.0.0.1', port: 40000, user: 'me', password: 'secret', database: 'shop'
      });
   });

   it('do not fill the empty fields', async () => {
      const config = await connectWith({ host: '', port: 0, user: '', password: '', database: '' }, poolSize);
      expect(config).toMatchObject({ host: 'localhost', port: 5432, user: pg.defaults.user, database: 'postgres' });
      expect(config.password).toBeFalsy();
   });

   it('do not fill what a connection string leaves out', async () => {
      const config = await connectWith({ password: '', connectionString: 'postgres://you@string-host' }, poolSize);
      expect(config).toMatchObject({ host: 'string-host', port: 5433, user: 'you', database: 'shop', ssl: false });
      expect(config.password).toBeFalsy();
   });

   it('do not change the session', async () => {
      const { options } = await connectWith({}, poolSize);
      for (const name of ['options', 'application_name', 'client_encoding', 'replication', 'binary', 'sslnegotiation'])
         expect(options[name], name).toBeFalsy();
   });

   it('stay in the environment, for the programs the app starts', async () => {
      await connectWith({}, poolSize);
      for (const [name, value] of Object.entries(VARIABLES)) expect(process.env[name]).toBe(value);
   });
});
