/**
 * SSH tunnels that drop (computer suspended, other network, VPN) and come back. The SSH server is reached through
 * a proxy of the test, that can cut the connections and refuse the new ones.
 */
import { getTestDatabases, getTestProfile, getTestSsh, TestEngineName } from 'common/libs/testConnections';
import * as net from 'net';
import * as os from 'os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const inTime = <T>(promise: Promise<T>) => Promise.race([promise, delay(15000).then(() => {
   throw new Error('No answer');
})]);

class SshProxy {
   private readonly _sockets = new Set<net.Socket>();
   private _server?: net.Server;
   private _isUp = true;
   port = 0;

   async start () {
      const ssh = getTestSsh();
      this._server = net.createServer(client => {
         if (!this._isUp) {
            client.destroy();
            return;
         }
         const server = net.connect(Number(ssh.port), ssh.host);
         for (const [socket, other] of [[client, server], [server, client]]) {
            this._sockets.add(socket);
            socket.on('error', (): null => null);
            socket.on('close', () => {
               this._sockets.delete(socket);
               other.destroy();
            });
         }
         client.pipe(server).pipe(client);
      });
      await new Promise<void>(resolve => this._server.listen(0, '127.0.0.1', resolve));
      this.port = (this._server.address() as net.AddressInfo).port;
   }

   get sessions () {
      return this._sockets.size / 2;
   }

   cut () {
      this._isUp = false;
      for (const socket of this._sockets) socket.destroy();
   }

   restore () {
      this._isUp = true;
   }

   stop () {
      this.cut();
      this._server.close();
   }
}

const engines = getTestEngines().filter(({ customizations }) => customizations.sshConnection && getTestProfile() === 'current');

describe.skipIf(!engines.length)('SSH tunnels that drop', () => {
   for (const engine of engines) {
      describe.sequential(engine.name, () => {
         const proxy = new SshProxy();
         const [host, port] = getTestDatabases()[engine.name as TestEngineName].remote;
         const connect = () => engine.connect({ overrides: { host, port, ssh: { ...getTestSsh(), host: '127.0.0.1', port: proxy.port } } });
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         let client: any;

         beforeEach(async () => {
            await proxy.start();
            proxy.restore();
            client = await connect();
         });

         afterEach(async () => {
            await client.destroy();
            proxy.stop();
         });

         it('go on with the next query once the network is back', async () => {
            await Promise.all([1, 2, 3].map(() => client.raw('SELECT 1 AS n')));
            for (let i = 0; i < 2; i++) {
               proxy.cut();
               await delay(300);
               // Told, and not by an empty message
               await expect(inTime(client.raw('SELECT 1 AS n'))).rejects.toThrow(/\w/);
               proxy.restore();
               await expect(inTime(client.raw('SELECT 1 AS n'))).resolves.toBeDefined();
            }
            await Promise.all(Array.from({ length: 8 }, () => inTime(client.raw('SELECT 1 AS n'))));
            expect(proxy.sessions).toBe(1);
         });

         it('tell that the transaction of a tab is lost, never going on without it', async () => {
            const tab = { autocommit: false, tabUid: 'ssh-lost', schema: engine.schema };
            await client.raw('SELECT 1 AS n', tab);
            proxy.cut();
            await delay(300);
            proxy.restore();
            await expect(inTime(client.raw('SELECT 1 AS n', tab))).rejects.toThrow(/connection.*lost/i);
            await expect(inTime(client.raw('SELECT 1 AS n', tab))).resolves.toBeDefined();
         });

         it('are reachable only from this computer', async () => {
            const { port: localPort } = await client._connections.getDbConfig();
            const addresses = Object.values(os.networkInterfaces()).flat().filter(({ family, internal }) => family === 'IPv4' && !internal);
            const answers = await Promise.all(addresses.map(({ address }) => new Promise<boolean>(resolve => {
               const socket = net.connect({ host: address, port: localPort, timeout: 2000 }, () => resolve(true));
               socket.on('error', () => resolve(false));
               socket.on('timeout', () => resolve(false));
               socket.on('connect', () => socket.destroy());
            })));
            expect(answers).not.toContain(true);
         });

         it('are not closed with the ones of other connections to the same server', async () => {
            const other = await connect();
            await other.raw('SELECT 1 AS n');
            await other.destroy();
            await delay(300);
            await Promise.all(Array.from({ length: 5 }, () => inTime(client.raw('SELECT 1 AS n'))));
         });
      });
   }
});
