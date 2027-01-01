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

   it('has the defaults of the driver for what the string leaves out', async () => {
      expect(await configOf('postgres://me@db.internal')).toMatchObject({ user: 'me', database: 'me' });
      expect(open).toHaveBeenLastCalledWith('db.internal', 5432);
      await configOf('postgres:///shop');
      expect(open).toHaveBeenLastCalledWith('localhost', 5432);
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

   it('is left to the driver without a tunnel', async () => {
      const connectionString = 'postgres://me@db.internal/shop';
      expect(await configOf(connectionString, { ssh: undefined })).toMatchObject({ connectionString });
      expect(open).not.toHaveBeenCalled();
   });
});
