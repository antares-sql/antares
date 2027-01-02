/**
 * The driver gives the connection string priority over everything else, also over the local end of the SSH tunnel:
 * the app would reach the server without it, and say nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SshTunnel } from '../../../src/main/libs/db/core/SshTunnel';
import { PostgreSQLConnections, PostgreSQLParams } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLConnections';

const configOf = (connectionString: string, extra: Partial<PostgreSQLParams> = {}) => new PostgreSQLConnections({
   host: 'field-host', port: 1111, user: 'field-user', password: 'field-password', database: '', schema: '', readonly: false, ssh: { host: 'bastion' }, connectionString, ...extra
} as PostgreSQLParams).getDbConfig();

let open: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
   open = vi.spyOn(SshTunnel.prototype, 'open').mockResolvedValue(40000);
});
afterEach(() => vi.restoreAllMocks());

describe('connection string through an SSH tunnel', () => {
   it('goes to the server of the string, through the tunnel', async () => {
      const config = await configOf('postgres://me:se%40cret@db.internal:5433/shop');
      expect(open).toHaveBeenCalledWith('db.internal', 5433);
      expect(config).toMatchObject({ host: '127.0.0.1', port: 40000, user: 'me', password: 'se@cret', database: 'shop' });
      // The driver would read it again, and so would the workers of exports and imports
      expect(config.connectionString).toBeUndefined();
   });

   it('has the fields of the connection for what the string leaves out', async () => {
      expect(await configOf('postgres://me@db.internal', { database: 'field-db' })).toMatchObject({ user: 'me', password: 'field-password', database: 'field-db' });
      expect(open).toHaveBeenLastCalledWith('db.internal', 1111);
      await configOf('postgres:///shop');
      expect(open).toHaveBeenLastCalledWith('field-host', 1111);
   });

   it('opens the database chosen later', async () => {
      expect(await configOf('postgres://me@db.internal/shop', { database: 'other', isDatabaseSwitched: true }))
         .toMatchObject({ host: '127.0.0.1', port: 40000, user: 'me', database: 'other' });
   });

   it('checks the certificate with the name of the server', async () => {
      expect((await configOf('postgres://db.internal/shop?sslmode=verify-full')).ssl).toMatchObject({ servername: 'db.internal' });
      expect((await configOf('postgres://db.internal/shop?ssl=true')).ssl).toMatchObject({ servername: 'db.internal' });
      expect((await configOf('postgres://db.internal/shop', { ssl: { rejectUnauthorized: false } })).ssl)
         .toEqual({ rejectUnauthorized: false, servername: 'db.internal' });
      expect((await configOf('postgres://db.internal/shop')).ssl).toBeFalsy();
   });

   it('refuses a local socket', async () => {
      await expect(configOf('postgres://%2Ftmp/shop')).rejects.toThrow(/SSH tunnel/);
      expect(open).not.toHaveBeenCalled();
   });

   it('is read in the same way without a tunnel, with its other options', async () => {
      const config = await configOf('postgres://db.internal/shop?options=-c%20geqo%3Doff&sslmode=disable', { ssh: undefined, ssl: {} });
      expect(config).toMatchObject({ host: 'db.internal', port: 1111, user: 'field-user', password: 'field-password', database: 'shop', options: '-c geqo=off', ssl: false });
      expect(config.connectionString).toBeUndefined();
      expect(open).not.toHaveBeenCalled();
   });

   it('can be given to the workers, also when it accepts any name in the certificate', async () => {
      const config = await configOf('postgres://db.internal/shop?sslmode=no-verify&uselibpqcompat=false', { ssh: undefined });
      expect(config.ssl).toEqual({ rejectUnauthorized: false });
      const any = await configOf(`postgres://db.internal/shop?uselibpqcompat=true&sslmode=require&sslrootcert=${encodeURIComponent(__filename)}`, { ssh: undefined });
      expect(structuredClone(any).ssl).toMatchObject({ isAnyNameAccepted: true });
   });

   it('leaves the name of the certificate out only with its option, and never against the string', async () => {
      const ssl = { rejectUnauthorized: true, verifyIdentity: false } as PostgreSQLParams['ssl'];
      const config = await configOf('', { ssl });
      expect(structuredClone(config).ssl).toEqual({ rejectUnauthorized: true, isAnyNameAccepted: true, servername: 'localhost' });
      expect((await configOf('', { ssl: { rejectUnauthorized: true } })).ssl).not.toHaveProperty('isAnyNameAccepted');
      expect((await configOf('postgres://db.internal/shop?sslmode=verify-full', { ssl })).ssl).not.toHaveProperty('isAnyNameAccepted');
   });

   it('refuses what is not a connection string', async () => {
      await expect(configOf('localhost:5432/shop')).rejects.toThrow(/postgres:\/\//);
   });
});
