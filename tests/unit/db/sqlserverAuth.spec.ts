import { authFields, isEntraAuth } from 'common/libs/connectionAuth';
import { describe, expect, it } from 'vitest';

import { buildClientParams } from '../../../src/main/libs/db/core/connectionParams';
import { SQLServerConnections } from '../../../src/main/libs/db/engines/sqlserver/SQLServerConnections';

const connection = (props = {}) => buildClientParams({
   uid: 'c',
   client: 'mssql',
   host: 'db.example.com',
   port: 1433,
   user: 'u',
   password: 'p',
   database: 'app',
   ask: false,
   readonly: false,
   singleConnectionMode: false,
   ssl: false,
   untrustedConnection: false,
   ssh: false,
   ...props
});

const driverConfig = (props = {}) => new SQLServerConnections(connection(props)).driverConfig();

describe('SQL Server authentication', () => {
   it('logs in with user and password by default', async () => {
      const config = await driverConfig();
      expect(config.authentication).toBeUndefined();
      expect(config).toMatchObject({ user: 'u', password: 'p', options: { encrypt: false, trustServerCertificate: true } });
   });

   it('uses NTLM with the Windows domain', async () => {
      const config = await driverConfig({ authType: 'ntlm', domain: 'CORP' });
      expect(config.authentication).toEqual({ type: 'ntlm', options: { userName: 'u', password: 'p', domain: 'CORP' } });
   });

   it('uses the default Entra ID credentials, always encrypted and with a verified certificate', async () => {
      const config = await driverConfig({ authType: 'entra-default' });
      expect(config.authentication).toEqual({ type: 'azure-active-directory-default', options: {} });
      expect(config.options).toMatchObject({ encrypt: true, trustServerCertificate: false });
   });

   it('uses an Entra ID service principal: client id and secret in the user and password fields', async () => {
      const config = await driverConfig({ authType: 'entra-service-principal', tenantId: 'tenant' });
      expect(config.authentication).toEqual({
         type: 'azure-active-directory-service-principal-secret',
         options: { clientId: 'u', clientSecret: 'p', tenantId: 'tenant' }
      });
   });

   it('describes the fields of the connection panel', () => {
      expect(authFields()).toEqual({ user: 'connection.user', password: 'connection.password', domain: false, tenantId: false });
      expect(authFields('ntlm').domain).toBe(true);
      expect(authFields('entra-default')).toMatchObject({ user: null, password: null });
      expect(authFields('entra-service-principal')).toMatchObject({ user: 'connection.clientId', password: 'connection.clientSecret', tenantId: true });
      expect(isEntraAuth('entra-default')).toBe(true);
      expect(isEntraAuth('ntlm')).toBe(false);
   });
});
