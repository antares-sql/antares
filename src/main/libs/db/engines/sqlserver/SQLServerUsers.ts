import * as antares from 'common/interfaces/antares';

import { changedAttributes, isRenamed, listDiff, scopeDiff } from '../../core/users';
import { SQLServerDialect } from './SQLServerDialect';

/** Database privileges: CONNECT and the fixed database roles (granted by role membership) */
export const databasePrivileges = [
   'CONNECT',
   'db_owner',
   'db_datareader',
   'db_datawriter',
   'db_ddladmin',
   'db_securityadmin',
   'db_accessadmin',
   'db_backupoperator',
   'db_denydatareader',
   'db_denydatawriter'
];

/** Database user mapped to the login, per database (missing = no user) */
export type DatabaseUsers = Record<string, string>;

/**
 * Users management SQL for SQL Server. Accounts are server logins; database privileges are the
 * memberships of the database user mapped to the login, created when the first privilege is granted.
 * Statements in another database run with [db].sys.sp_executesql: USE would change the database
 * of the pooled connection. Pure: builds statements, never executes them.
 */
export class SQLServerUsers {
   private readonly _dialect = new SQLServerDialect();

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   /** A statement run in another database */
   inDatabase (database: string, sql: string): string {
      return `EXEC ${this._q(database)}.sys.sp_executesql ${this._str(sql)}`;
   }

   private _loginOptions (attributes: Record<string, antares.UserAttributeValue>): string[] {
      const options: string[] = [];
      if (attributes.defaultDatabase) options.push(`DEFAULT_DATABASE = ${this._q(String(attributes.defaultDatabase))}`);
      if ('checkPolicy' in attributes) options.push(`CHECK_POLICY = ${attributes.checkPolicy ? 'ON' : 'OFF'}`);
      if ('checkExpiration' in attributes) options.push(`CHECK_EXPIRATION = ${attributes.checkExpiration ? 'ON' : 'OFF'}`);
      return options;
   }

   private _rolesAndPrivileges (params: antares.SaveUserParams, login: string): string[] {
      const roles = listDiff(params.original?.roles, params.user.roles);
      const global = listDiff(params.original?.globalPrivileges, params.user.globalPrivileges);

      return [
         ...roles.removed.map(role => `ALTER SERVER ROLE ${this._q(role)} DROP MEMBER ${this._q(login)}`),
         ...roles.added.map(role => `ALTER SERVER ROLE ${this._q(role)} ADD MEMBER ${this._q(login)}`),
         // Server permissions are granted only with master as current database
         ...global.removed.map(privilege => this.inDatabase('master', `REVOKE ${privilege} FROM ${this._q(login)}`)),
         ...global.added.map(privilege => this.inDatabase('master', `GRANT ${privilege} TO ${this._q(login)}`))
      ];
   }

   /** Database users: created for the first privilege, dropped with the last one */
   private _databasePrivileges (params: antares.SaveUserParams, login: string, users: DatabaseUsers): string[] {
      const before = params.original?.privileges?.database ?? {};
      const after = params.user.privileges?.database ?? {};
      const statements: string[] = [];

      for (const { object: database, added, removed } of scopeDiff(before, after)) {
         const user = users[database] ?? login;
         const run = (sql: string) => statements.push(this.inDatabase(database, sql));

         if (!users[database] && added.length)
            run(`CREATE USER ${this._q(user)} FOR LOGIN ${this._q(login)}`);

         removed.forEach(privilege => run(privilege === 'CONNECT'
            ? `REVOKE CONNECT FROM ${this._q(user)}`
            : `ALTER ROLE ${this._q(privilege)} DROP MEMBER ${this._q(user)}`));
         added.forEach(privilege => run(privilege === 'CONNECT'
            ? `GRANT CONNECT TO ${this._q(user)}`
            : `ALTER ROLE ${this._q(privilege)} ADD MEMBER ${this._q(user)}`));

         if (users[database] && !(after[database] ?? []).length)
            run(`DROP USER ${this._q(user)}`);
      }

      return statements;
   }

   createUser (params: antares.SaveUserParams): string[] {
      const { user, password } = params;
      const attributes = user.attributes ?? {};
      const options = [`PASSWORD = ${this._str(password ?? '')}`, ...this._loginOptions(attributes)];

      return [
         `CREATE LOGIN ${this._q(user.name)} WITH ${options.join(', ')}`,
         ...(attributes.canLogin === false ? [`ALTER LOGIN ${this._q(user.name)} DISABLE`] : []),
         ...this._rolesAndPrivileges(params, user.name),
         ...this._databasePrivileges(params, user.name, {})
      ];
   }

   /**
    * `oldPassword`: users changing their own password without ALTER ANY LOGIN must give the current one
    */
   alterUser (params: antares.SaveUserParams, users: DatabaseUsers = {}, oldPassword?: string): string[] {
      const { user, original, password } = params;
      const current = original?.name ?? user.name;
      const attributes = changedAttributes(user, original);
      const statements: string[] = [];

      if (isRenamed(user, original))
         statements.push(`ALTER LOGIN ${this._q(current)} WITH NAME = ${this._q(user.name)}`);

      const login = user.name;
      if (password) {
         const old = oldPassword ? ` OLD_PASSWORD = ${this._str(oldPassword)}` : '';
         statements.push(`ALTER LOGIN ${this._q(login)} WITH PASSWORD = ${this._str(password)}${old}`);
      }

      // CHECK_EXPIRATION = ON needs CHECK_POLICY = ON: the policy is set first
      const options = this._loginOptions(attributes);
      if (options.length) statements.push(`ALTER LOGIN ${this._q(login)} WITH ${options.join(', ')}`);
      if ('canLogin' in attributes) statements.push(`ALTER LOGIN ${this._q(login)} ${attributes.canLogin ? 'ENABLE' : 'DISABLE'}`);

      return [
         ...statements,
         ...this._rolesAndPrivileges(params, login),
         ...this._databasePrivileges(params, login, users)
      ];
   }

   /** The database users mapped to the login go first: they are not dropped with it */
   dropUser (user: antares.UserIdentity, users: DatabaseUsers = {}): string[] {
      return [
         ...Object.entries(users).map(([database, name]) => this.inDatabase(database, `DROP USER ${this._q(name)}`)),
         `DROP LOGIN ${this._q(user.name)}`
      ];
   }
}
