/**
 * Connections through a local socket (#880), as saved by the connection panel: a named pipe on Windows (MySQL and
 * MariaDB only), a Unix socket elsewhere. The databases run in containers, so the socket is a relay to their port.
 * ANTARES_TEST_SOCKET_MYSQL, _MARIA and _PG use the real socket of a server instead.
 */
import { ConnectionParams } from 'common/interfaces/antares';
import { getTestDatabases } from 'common/libs/testConnections';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildClientParams } from '../../src/main/libs/db/core/connectionParams';
import { createClient } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';

const isWindows = process.platform === 'win32';
const db = getTestDatabases();
const PG_PORT = 5999;

for (const { name } of getTestEngines().filter(({ name }) => ['mysql', 'maria'].includes(name) || (name === 'pg' && !isWindows))) {
   describe.sequential(`${name} through a socket`, () => {
      const client = name as 'mysql' | 'maria' | 'pg';
      const server = db[client];
      const realSocket = process.env[`ANTARES_TEST_SOCKET_${client.toUpperCase()}`];
      let folder: string;
      let relay: net.Server;
      let relayed = 0;
      let socket = realSocket;

      const connect = async (host: string, poolSize: number) => {
         const params = buildClientParams({ ...server, client, host, ssl: true, ssh: false } as unknown as ConnectionParams);
         const connection = createClient({ uid: 'socket', client, params, poolSize, logger: () => undefined });
         await connection.connect();
         return connection;
      };

      beforeAll(async () => {
         if (realSocket) return;
         folder = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-sock-'));
         socket = isWindows ? `\\\\.\\pipe\\antares-test-${client}-${process.pid}` : path.join(folder, client === 'pg' ? `.s.PGSQL.${PG_PORT}` : 'mysqld.sock');
         relay = net.createServer(local => {
            relayed++;
            const remote = net.connect(server.port, server.host);
            local.pipe(remote).pipe(local);
            local.on('error', () => remote.destroy());
            remote.on('error', () => local.destroy());
         });
         await new Promise<void>(resolve => relay.listen(socket, resolve));
      });

      afterAll(() => {
         relay?.close();
         if (folder) fs.rmSync(folder, { recursive: true, force: true });
      });

      it.each([['pool', 5], ['single connection', 0]])('runs queries, with a %s', async (_, poolSize) => {
         const connection = await connect(socket, poolSize);
         try {
            const { rows } = await connection.raw('SELECT 1 AS one');
            expect(Number(rows[0].one)).toBe(1);
            // The connection of a tab with manual commit
            const tab = await connection.raw('SELECT 2 AS two', { tabUid: 'T1', autocommit: false });
            expect(Number(tab.rows[0].two)).toBe(2);
            if (!realSocket) expect(relayed).toBeGreaterThanOrEqual(2);
         }
         finally {
            connection.destroyConnectionToCommit('T1');
            await connection.destroy();
         }
      });

      if (!isWindows) {
         it('says that the socket is not there', async () => {
            await expect(connect('/antares-missing/server.sock', 0)).rejects.toThrow(/not found/);
         });
      }
   });
}
