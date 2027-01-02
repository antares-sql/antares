/** The certificate that MySQL creates for itself has no host name: who uses its CA must not take it for the one of the host */
import { getTestDatabases, getTestProfile } from 'common/libs/testConnections';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';

import { compose } from '../../scripts/compose';
import { createClient } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';

// Old servers can have a TLS that Node refuses
describe.runIf(getTestEngines().some(({ name }) => name === 'mysql') && getTestProfile() === 'current')('mysql certificate', () => {
   let ca: string;
   beforeAll(() => {
      const { stdout } = compose(['-f', path.join(__dirname, '../../docker/docker-compose.yml'), 'exec', '-T', 'mysql', 'sh', '-c', 'cat /var/lib/mysql/ca.pem'], { encoding: 'utf8' });
      expect(stdout).toContain('BEGIN CERTIFICATE');
      ca = String(stdout);
   });

   const connect = async (host: string, rejectUnauthorized: boolean, poolSize: number, ssl = {}) => {
      const { port, user, password } = getTestDatabases().mysql;
      const params = { host, port, user, password, schema: '', ssl: { ca, rejectUnauthorized, ...ssl } };
      const client = createClient({ client: 'mysql', uid: 'tls', params: params as never, poolSize });
      try {
         await client.connect();
         return (await client.raw('SHOW STATUS LIKE \'Ssl_cipher\'')).rows[0].Value as string;
      }
      finally {
         client.destroy();
      }
   };

   it.each([0, 5])('with another name is refused, before the password is sent (pool: %s)', async poolSize => {
      await expect(connect('localhost', true, poolSize)).rejects.toThrow(/certificate.*localhost[^]*Don't check the host name/s);
   });

   it('is accepted with the option that trusts any certificate', async () => {
      expect(await connect('localhost', false, 5)).not.toBe('');
   });

   it('is accepted without the check of the name, but only from its CA', async () => {
      expect(await connect('localhost', true, 5, { verifyIdentity: false })).not.toBe('');
      await expect(connect('localhost', true, 5, { verifyIdentity: false, ca: undefined })).rejects.toThrow(/certificate/);
   });

   it('is checked only against its CA when the host is an address, that has no name to compare', async () => {
      expect(await connect('127.0.0.1', true, 5)).not.toBe('');
   });
});
