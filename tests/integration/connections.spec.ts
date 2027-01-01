/**
 * Connection management: pool/single connection, error recovery, query tabs with autocommit off,
 * query cancellation and SSH tunnels.
 */
import { execSync } from 'child_process';
import customizations from 'common/customizations';
import { getTestDatabases, getTestProfile, getTestSsh, TestEngineName } from 'common/libs/testConnections';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { hasCapability } from '../../src/main/libs/db/core/contracts';
import { keyTypeOf } from '../../src/main/libs/db/core/sshHostKeys';
import { SshTunnel } from '../../src/main/libs/db/core/SshTunnel';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_tx';
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

for (const engine of getTestEngines()) {
   const { schema } = engine;

   describe.sequential(`${engine.name} connections`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const count = async () => {
         const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${table()}`);
         return Number(rows[0].n ?? rows[0].N);
      };
      const tab = (tabUid: string) => ({ autocommit: false, tabUid, schema });

      beforeAll(async () => {
         client = await engine.connect();
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${q('id')} INTEGER)`);
      });

      afterAll(async () => {
         if (!client) return;
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.destroy();
      });

      it('keeps working after a failed query', async () => {
         await expect(client.raw('SELECT * FROM it_not_existing_table')).rejects.toThrow();
         await expect(client.raw(`SELECT COUNT(*) AS n FROM ${table()}`)).resolves.toBeDefined();
      });

      it('runs many queries concurrently on the pool', async () => {
         const results = await Promise.all(Array.from({ length: 20 }, () => count()));
         expect(results.every(n => n === 0)).toBe(true);
      });

      it('rolls back a tab transaction', async () => {
         await client.raw(`INSERT INTO ${table()} (${q('id')}) VALUES (1)`, tab('t1'));
         expect(await count()).toBe(0); // not visible outside the transaction

         await client.rollbackTab('t1');
         expect(await count()).toBe(0);
      });

      it('commits a tab transaction', async () => {
         await client.raw(`INSERT INTO ${table()} (${q('id')}) VALUES (2)`, tab('t2'));
         await client.raw(`INSERT INTO ${table()} (${q('id')}) VALUES (3)`, tab('t2'));
         expect(await count()).toBe(0);

         await client.commitTab('t2');
         expect(await count()).toBe(2);
         client.destroyConnectionToCommit('t2');
      });

      it('keeps tab transactions independent', async () => {
         await client.raw(`INSERT INTO ${table()} (${q('id')}) VALUES (4)`, tab('a'));
         // A second tab only reads: concurrent writers would just wait on locks (SQLite allows one writer)
         const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${table()}`, tab('b'));
         expect(Number(rows[0].n ?? rows[0].N)).toBe(2);
         await client.rollbackTab('b');
         await client.commitTab('a');
         client.destroyConnectionToCommit('a');
         client.destroyConnectionToCommit('b');
         expect(await count()).toBe(3);
      });

      it('cancels a running tab query', async ({ skip }) => {
         if (!hasCapability(client, 'cancelQueries')) skip();
         const sleep = engine.name === 'pg' ? 'SELECT pg_sleep(20)' : engine.name === 'mssql' ? 'WAITFOR DELAY \'00:00:20\'' : engine.name === 'duckdb' ? 'SELECT max(a.range * b.range) FROM range(10000000) a, range(1000000) b' : 'SELECT SLEEP(20)';
         const started = Date.now();
         const running = client.raw(sleep, { autocommit: true, tabUid: 'slow' }).catch((err: Error) => err);

         await delay(500);
         await client.killTabQuery('slow');
         await running;

         expect(Date.now() - started).toBeLessThan(10_000);
         // The connection is still usable afterwards
         expect(await count()).toBe(3);
      });

      // The command that cancels goes through another connection: late, it stopped the next query of the tab
      it('a late cancel does not stop the next query of the tab', async ({ skip }) => {
         if (!['mysql', 'maria', 'pg'].includes(engine.name)) skip();
         const sleep = (seconds: number) => engine.name === 'pg' ? `SELECT pg_sleep(${seconds}) AS s` : `SELECT SLEEP(${seconds}) AS s`;
         const single = await engine.connect({ poolSize: 1 });
         try {
            await single.raw('SELECT 1', tab('late'));
            // The only connection of the pool is busy: the cancel waits for it, and the query ends in the meantime
            const busy = single.raw(sleep(1), { autocommit: true });
            const cancelled = single.raw(sleep(0.3), tab('late')).catch((err: Error) => err);
            await delay(100);
            const cancelling = single.killTabQuery('late');
            await cancelled;

            const { rows } = await single.raw(sleep(1.5), tab('late'));
            if (engine.name !== 'pg') expect(Number(rows[0].s)).toBe(0); // 1: interrupted
            await Promise.all([busy, cancelling]);
         }
         finally {
            single.destroyConnectionToCommit('late');
            await single.destroy();
         }
      });

      // Cancelling an export of a tab with manual commit must not lose its changes: the flag says where it would
      it('a cancelled query of a tab with manual commit keeps its transaction, unless the engine aborts it', async ({ skip }) => {
         if (!hasCapability(client, 'cancelQueries')) skip();
         const sleep = engine.name === 'pg' ? 'SELECT pg_sleep(20)' : engine.name === 'mssql' ? 'WAITFOR DELAY \'00:00:20\'' : engine.name === 'duckdb' ? 'SELECT max(a.range * b.range) FROM range(10000000) a, range(1000000) b' : 'SELECT SLEEP(20)';
         const before = await count();
         await client.raw(`INSERT INTO ${table()} (${q('id')}) VALUES (9)`, tab('kept'));
         const running = client.raw(sleep, tab('kept')).catch((err: Error) => err);
         await delay(500);
         await client.killTabQuery('kept');
         await running;

         try {
            if (customizations[engine.name].cancelAbortsTransaction)
               await expect(client.raw(`SELECT COUNT(*) AS n FROM ${table()}`, tab('kept'))).rejects.toThrow();
            else {
               const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${table()}`, tab('kept'));
               expect(Number(rows[0].n ?? rows[0].N)).toBe(before + 1);
            }
         }
         finally {
            await client.rollbackTab('kept').catch((): null => null);
            client.destroyConnectionToCommit('kept');
         }
         expect(await count()).toBe(before);
      });

      it('supports single connection mode', async () => {
         const one = engine.name === 'firebird' ? 'SELECT 1 AS x FROM RDB$DATABASE' : 'SELECT 1 AS x';
         const single = await engine.connect({ poolSize: 0 });
         try {
            for (let i = 0; i < 3; i++)
               await expect(single.raw(one)).resolves.toBeDefined();
            await expect(single.raw('SELECT * FROM it_not_existing_table')).rejects.toThrow();
            await expect(single.raw(one)).resolves.toBeDefined();
         }
         finally {
            await single.destroy();
         }
      });

      // A pool has few connections: each one not given back is lost, and without any left every query waits forever
      describe('connections given back to the pool', () => {
         const one = engine.name === 'firebird' ? 'SELECT 1 AS x FROM RDB$DATABASE' : 'SELECT 1 AS x';
         const TRIES = 6; // One more than the connections of the pool
         const inTime = <T>(promise: Promise<T>) => Promise.race([
            promise,
            delay(8000).then(() => {
               throw new Error('Still waiting for a connection');
            })
         ]);
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         let pooled: any;

         beforeEach(async () => {
            pooled = await engine.connect({ poolSize: 5 });
         });

         afterEach(async () => {
            await Promise.race([Promise.resolve(pooled.destroy()).catch((): null => null), delay(1000)]);
         });

         it('after queries on a schema that doesn\'t exist', async () => {
            for (let i = 0; i < TRIES; i++)
               await inTime(pooled.raw(one, { schema: 'it_missing_schema', autocommit: true, tabUid: 'x' }).catch((): null => null));
            await inTime(pooled.raw(one));
         });

         it.skipIf(engine.name !== 'pg')('after a schema that could not be set', async () => {
            const use = vi.spyOn(pooled, 'use').mockRejectedValue(new Error('refused'));
            for (let i = 0; i < TRIES; i++)
               await expect(inTime(pooled.raw(one, { schema }))).rejects.toThrow('refused');
            use.mockRestore();
            await inTime(pooled.raw(one));
         });

         it.skipIf(!['mysql', 'maria', 'pg'].includes(engine.name))('after a keepalive that fails', async () => {
            const pool = pooled._connections._main;
            const method = engine.name === 'pg' ? 'connect' : 'getConnection';
            const borrow = pool[method].bind(pool);
            // The connection is lost while the keepalive is using it
            const lost = vi.spyOn(pool, method).mockImplementation(async () => {
               const connection = await borrow();
               vi.spyOn(connection, engine.name === 'pg' ? 'query' : 'ping').mockRejectedValueOnce(new Error('lost'));
               return connection;
            });
            for (let i = 0; i < TRIES; i++) await inTime(pooled._connections.keepAlive());
            expect(lost).toHaveBeenCalledTimes(TRIES);
            lost.mockRestore();
            await inTime(pooled.raw(one));
         });

         it('with more queries at once than connections, each reading the details of its columns', async () => {
            const query = `SELECT * FROM ${table()}`;
            const results = await inTime(Promise.all(Array.from({ length: 12 }, (_, i) =>
               pooled.raw(query, { schema, nest: true, details: true, autocommit: true, tabUid: `many${i}` }))));
            expect(results).toHaveLength(12);
            for (const { fields } of results as { fields: { name: string }[] }[]) expect(fields.map(field => field.name)).toEqual(['id']);
            await inTime(pooled.raw(one));
         });
      });

      // #820, #990, #790: connections closed by the server, a firewall or a NAT while idle
      describe.skipIf(!['mysql', 'maria', 'pg'].includes(engine.name))('connections closed by the server', () => {
         const isPg = engine.name === 'pg';
         const pidQuery = isPg ? 'SELECT pg_backend_pid() AS pid' : 'SELECT CONNECTION_ID() AS pid';
         const pidOf = async (c: { raw: (sql: string, args?: unknown) => Promise<{ rows: { pid: number }[] }> }, args?: unknown) =>
            Number((await c.raw(pidQuery, args)).rows[0].pid);
         const kill = (pid: number) => client.raw(isPg ? `SELECT pg_terminate_backend(${pid})` : `KILL ${pid}`);
         /** Every backend of the test user except the ones of the killing client */
         const killOthers = async () => {
            const own = await pidOf(client);
            const { rows } = await client.raw(isPg
               ? `SELECT pid FROM pg_stat_activity WHERE usename = current_user AND pid <> ${own}`
               : `SELECT ID AS pid FROM information_schema.PROCESSLIST WHERE USER = SUBSTRING_INDEX(CURRENT_USER(), '@', 1) AND ID <> ${own}`);
            for (const row of rows) await kill(Number(row.pid ?? row.PID)).catch((): null => null);
         };

         const unhandled: unknown[] = [];
         const onUnhandled = (err: unknown) => unhandled.push(err);

         beforeAll(() => {
            process.on('uncaughtException', onUnhandled);
            process.on('unhandledRejection', onUnhandled);
         });

         afterAll(() => {
            process.off('uncaughtException', onUnhandled);
            process.off('unhandledRejection', onUnhandled);
         });

         it('reconnects the single connection without unhandled errors', async () => {
            const single = await engine.connect({ poolSize: 0 });
            try {
               const pid = await pidOf(single);
               await kill(pid);
               await delay(300);

               expect(await pidOf(single)).not.toBe(pid);
               expect(unhandled).toEqual([]);
            }
            finally {
               await single.destroy();
            }
         });

         it('reports the lost transaction of a tab, then opens a new one', async () => {
            const pid = await pidOf(client, tab('lost'));
            await kill(pid);
            await delay(300);

            await expect(client.raw('SELECT 1 AS x', tab('lost'))).rejects.toThrow(/connection.*lost/i);
            expect(await pidOf(client, tab('lost'))).not.toBe(pid);
            client.destroyConnectionToCommit('lost');
            expect(unhandled).toEqual([]);
         });

         it('keeps the pool working when its idle connections are closed', async () => {
            const pooled = await engine.connect();
            try {
               await Promise.all([1, 2, 3].map(() => pooled.raw('SELECT 1 AS x')));
               await killOthers();
               await delay(300);

               await expect(pooled.raw('SELECT 1 AS x')).resolves.toBeDefined();
               expect(unhandled).toEqual([]);
            }
            finally {
               await pooled.destroy();
            }
         });
      });
   });
}

// SSH tunnels: databases are reached through the `ssh` service of docker/docker-compose.yml (none in the legacy one)
const compose = `node "${path.join(__dirname, '../../scripts/compose.js')}" -f "${path.join(__dirname, '../../docker/docker-compose.yml')}"`;
// Only the lines with 2222 as local port: rootless Podman forwards ports from inside the container, where the other end is listed too
const sshSessions = () => Number(execSync(`${compose} exec -T ssh sh -c "netstat -tn | grep -c ':2222 .*:.*ESTABLISHED' || true"`).toString().trim());

const sshTargets = getTestEngines()
   .filter(e => e.customizations.sshConnection && getTestProfile() === 'current')
   .map(e => ({ engine: e, remote: getTestDatabases()[e.name as TestEngineName].remote }));

describe.skipIf(sshTargets.length === 0)('SSH tunnels', () => {
   for (const { engine, remote } of sshTargets) {
      it(`${engine.name} through an SSH tunnel opens one SSH session and closes it on destroy`, async () => {
         const ssh = getTestSsh();
         const before = sshSessions();
         const client = await engine.connect({ overrides: { host: remote[0], port: remote[1], ssh } });

         try {
            await client.raw('SELECT 1 AS x');
            // A query tab with autocommit off opens its own DB connection
            await client.raw('SELECT 1 AS x', { autocommit: false, tabUid: 'ssh-tab' });
            await client.rollbackTab('ssh-tab');
            client.destroyConnectionToCommit('ssh-tab');

            expect(sshSessions() - before).toBe(1);
         }
         finally {
            await client.destroy();
         }

         await delay(500);
         expect(sshSessions()).toBe(before);
      });
   }

   const target = sshTargets.find(({ engine }) => engine.customizations.connectionString);

   // The server must see the address of the SSH server, not the one of this computer
   it.runIf(target)('a connection string goes through the tunnel too, also in exports and imports', async () => {
      const { user, password, database } = getTestDatabases().pg;
      const [host, port] = target.remote;
      const connectionString = `postgres://${user}:${password}@${host}:${port}/${database}`;
      const address = async (client: { raw: (sql: string) => Promise<{ rows: { address: string }[] }> }) =>
         (await client.raw('SELECT host(inet_client_addr()) AS address')).rows[0].address;

      const byFields = await target.engine.connect({ overrides: { host, port, ssh: getTestSsh() } });
      const byString = await target.engine.connect({ overrides: { host: '127.0.0.1', port: 1, connectionString, ssh: getTestSsh() } });
      const worker = await target.engine.connect({ overrides: { ...await byString.getDbConfig() } });
      try {
         const expected = await address(byFields);
         expect(await address(byString)).toBe(expected);
         expect(await address(worker)).toBe(expected);
      }
      finally {
         for (const client of [worker, byString, byFields]) await client.destroy();
      }
   });
});

// Host key verification against the real SSH server (the verifier main registers runs in the ssh2 handshake)
describe.skipIf(sshTargets.length === 0)('SSH host keys', () => {
   const { remote } = sshTargets[0] ?? { remote: [] }; // Runs also when skipped
   // ssh2-promise reuses an open SSH connection to the same user@host:port: a uniqueId of their own forces a handshake
   const ssh = (uniqueId: string) => ({ ...getTestSsh(), uniqueId });

   it('verifies the server key in the handshake and opens the tunnel once trusted', async () => {
      const keys: Buffer[] = [];
      const tunnel = new SshTunnel(ssh('host-key-trusted'), undefined, async (_host, _port, key) => {
         keys.push(key);
         return true;
      });
      try {
         await expect(tunnel.open(remote[0], remote[1])).resolves.toBeGreaterThan(0);
         expect(keys).toHaveLength(1);
         expect(keyTypeOf(keys[0])).toMatch(/^(ssh-|ecdsa-)/);
      }
      finally {
         tunnel.close();
      }
   });

   it('fails at once when the key is refused', async () => {
      const tunnel = new SshTunnel(ssh('host-key-refused'), undefined, async () => false);
      const started = Date.now();
      await expect(tunnel.open(remote[0], remote[1])).rejects.toThrow('is not trusted');
      // The SSH library would retry the refused handshake for several seconds
      expect(Date.now() - started).toBeLessThan(3000);
      expect(tunnel.isOpen).toBe(false);
   });

   it('asks again when the user connects again after a refusal', async () => {
      const refused = new SshTunnel(ssh('host-key-retry'), undefined, async () => false);
      await expect(refused.open(remote[0], remote[1])).rejects.toThrow('is not trusted');

      const verifier = vi.fn(async () => true);
      const trusted = new SshTunnel(ssh('host-key-retry'), undefined, verifier);
      try {
         await expect(trusted.open(remote[0], remote[1])).resolves.toBeGreaterThan(0);
         expect(verifier).toHaveBeenCalled();
      }
      finally {
         trusted.close();
      }
   });
});

// ProxyJump and ProxyCommand of ~/.ssh/config: the server of the tests is also its own jump host
describe.skipIf(sshTargets.length === 0)('SSH jump hosts', () => {
   const { engine, remote } = sshTargets[0] ?? { remote: [] }; // Runs also when skipped

   it('reaches the database through a jump host, and closes both sessions', async () => {
      await vi.waitFor(() => expect(sshSessions()).toBe(0), { timeout: 5000 }); // of the tests before
      const target = { ...getTestSsh(), host: '127.0.0.1', port: 2222 }; // As seen from the jump host
      const client = await engine.connect({ overrides: { host: remote[0], port: remote[1], ssh: { ...target, jumps: [getTestSsh()] } } });
      try {
         await client.raw('SELECT 1 AS x');
         expect(sshSessions()).toBeGreaterThan(0);
      }
      finally {
         await client.destroy();
      }
      await vi.waitFor(() => expect(sshSessions()).toBe(0), { timeout: 5000 });
   });

   it('runs over a ProxyCommand', async () => {
      const { host, port } = getTestSsh();
      const script = `const s=require('net').connect(${port},'${host}');process.stdin.pipe(s);s.pipe(process.stdout)`;
      const tunnel = new SshTunnel({ ...getTestSsh(), proxyCommand: `node -e "${script}"` }, undefined, null);
      try {
         await expect(tunnel.open(remote[0], remote[1])).resolves.toBeGreaterThan(0);
      }
      finally {
         tunnel.close();
      }
   });
});
