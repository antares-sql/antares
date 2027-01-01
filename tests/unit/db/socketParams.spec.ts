import { ConnectionParams } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { buildClientParams } from '../../../src/main/libs/db/core/connectionParams';
import { SocketDeps, socketParams } from '../../../src/main/libs/db/core/socketParams';

const found: string[] = [];
const deps = (extra: Partial<SocketDeps> = {}): SocketDeps => ({
   home: '/Users/me',
   exists: path => {
      found.push(path);
      return true;
   },
   isSandboxed: false,
   ...extra
});
const conn = (extra: Partial<ConnectionParams>) => ({ client: 'mysql', host: '127.0.0.1', port: 3306, ssh: false, ...extra }) as ConnectionParams;

describe('socketParams', () => {
   it('leaves servers, and engines without sockets, as they are', () => {
      expect(socketParams(conn({}), deps())).toBe(null);
      expect(socketParams(conn({ host: undefined }), deps())).toBe(null);
      expect(socketParams(conn({ client: 'mssql', host: '/tmp/x.sock' }), deps())).toBe(null);
      expect(socketParams(conn({ client: 'pg', host: '/tmp', connString: 'postgres://db' }), deps())).toBe(null);
      expect(socketParams(conn({ client: 'pg', host: '/tmp', port: 5432, connString: 'postgres:///shop' }), deps())).toEqual({ host: '/tmp', port: 5432 });
   });

   it('gives the path of the socket to MySQL and MariaDB', () => {
      for (const client of ['mysql', 'maria'] as const) {
         expect(socketParams(conn({ client, host: ' /run/mysqld/mysqld.sock ' }), deps()))
            .toEqual({ host: '/run/mysqld/mysqld.sock', port: 3306, socketPath: '/run/mysqld/mysqld.sock' });
      }
      expect(socketParams(conn({ host: '~/Library/Application Support/Local/run/a$&b/mysqld.sock' }), deps()).socketPath)
         .toBe('/Users/me/Library/Application Support/Local/run/a$&b/mysqld.sock');
   });

   it('does not open a named pipe to check it', () => {
      const exists = () => {
         throw new Error('opened');
      };
      expect(socketParams(conn({ host: '\\\\.\\pipe\\MySQL' }), deps({ exists })).socketPath).toBe('\\\\.\\pipe\\MySQL');
   });

   it('gives the folder of the socket to PostgreSQL, whose port names it', () => {
      const pg = (host: string) => socketParams(conn({ client: 'pg', host, port: 5433 }), deps());
      expect(pg('/var/run/postgresql/')).toEqual({ host: '/var/run/postgresql', port: 5433 });
      expect(found.at(-1)).toBe('/var/run/postgresql/.s.PGSQL.5433');
      expect(pg('/tmp/.s.PGSQL.5999')).toEqual({ host: '/tmp', port: 5999 });
      expect(found.at(-1)).toBe('/tmp/.s.PGSQL.5999');
   });

   it('explains what does not work', () => {
      const host = '/run/mysqld/mysqld.sock';
      expect(() => socketParams(conn({ host, ssh: true }), deps())).toThrow(/SSH tunnel/);
      expect(() => socketParams(conn({ host }), deps({ exists: () => false }))).toThrow(/"\/run\/mysqld\/mysqld\.sock" not found.*server is running/);
      expect(() => socketParams(conn({ host }), deps({ exists: () => false, isSandboxed: true }))).toThrow(/Flatpak or Snap/);
   });
});

describe('buildClientParams with a socket', () => {
   it('has no SSL', () => {
      const params = buildClientParams(conn({ host: '/run/mysqld/mysqld.sock', ssl: true }), undefined, undefined, deps());
      expect(params).toMatchObject({ socketPath: '/run/mysqld/mysqld.sock', ssl: undefined });
      expect(buildClientParams(conn({ ssl: true }), undefined, undefined, deps())).toMatchObject({ host: '127.0.0.1', ssl: { rejectUnauthorized: true } });
   });
});
