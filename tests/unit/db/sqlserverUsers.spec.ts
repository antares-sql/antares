import { describe, expect, it } from 'vitest';

import { SQLServerUsers } from '../../../src/main/libs/db/engines/sqlserver/SQLServerUsers';

const users = new SQLServerUsers();
const details = (props = {}) => ({ name: 'u', attributes: {}, globalPrivileges: [] as string[], privileges: {}, roles: [] as string[], ...props });

describe('SQLServerUsers', () => {
   it('creates a login, its server grants and the database users of its privileges', () => {
      expect(users.createUser({
         user: details({
            attributes: { canLogin: false, checkPolicy: true, checkExpiration: false, defaultDatabase: 'app' },
            globalPrivileges: ['VIEW SERVER STATE'],
            privileges: { database: { app: ['CONNECT', 'db_datareader'] } },
            roles: ['dbcreator']
         }),
         password: 'it\'s'
      })).toEqual([
         'CREATE LOGIN [u] WITH PASSWORD = N\'it\'\'s\', DEFAULT_DATABASE = [app], CHECK_POLICY = ON, CHECK_EXPIRATION = OFF',
         'ALTER LOGIN [u] DISABLE',
         'ALTER SERVER ROLE [dbcreator] ADD MEMBER [u]',
         'EXEC [master].sys.sp_executesql N\'GRANT VIEW SERVER STATE TO [u]\'',
         'EXEC [app].sys.sp_executesql N\'CREATE USER [u] FOR LOGIN [u]\'',
         'EXEC [app].sys.sp_executesql N\'GRANT CONNECT TO [u]\'',
         'EXEC [app].sys.sp_executesql N\'ALTER ROLE [db_datareader] ADD MEMBER [u]\''
      ]);
   });

   it('renames, changes its own password and drops the database user of the last privilege', () => {
      const original = details({ privileges: { database: { app: ['CONNECT'] } } });
      expect(users.alterUser(
         { original, user: details({ name: 'v', privileges: { database: { app: [] } } }), password: 'new' },
         { app: 'u_app' },
         'old'
      )).toEqual([
         'ALTER LOGIN [u] WITH NAME = [v]',
         'ALTER LOGIN [v] WITH PASSWORD = N\'new\' OLD_PASSWORD = N\'old\'',
         'EXEC [app].sys.sp_executesql N\'REVOKE CONNECT FROM [u_app]\'',
         'EXEC [app].sys.sp_executesql N\'DROP USER [u_app]\''
      ]);
   });

   it('drops the mapped database users before the login', () => {
      expect(users.dropUser({ name: 'u' }, { app: 'u' })).toEqual([
         'EXEC [app].sys.sp_executesql N\'DROP USER [u]\'',
         'DROP LOGIN [u]'
      ]);
   });
});
