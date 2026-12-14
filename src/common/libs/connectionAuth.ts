/**
 * Authentication methods of a connection besides user and password, for the engines that list them
 * in the `authTypes` customization (SQL Server). Shared by the connection panels and the main process.
 */
export type AuthType = 'sql' | 'ntlm' | 'entra-default' | 'entra-service-principal';

/** i18n key of the name of each method */
export const authTypeLabels: Record<AuthType, string> = {
   sql: 'connection.authSql',
   ntlm: 'connection.authNtlm',
   'entra-default': 'connection.authEntraDefault',
   'entra-service-principal': 'connection.authEntraServicePrincipal'
};

export interface AuthFields {
   /** i18n key of the label of the user field, null = no user field */
   user: string | null;
   /** i18n key of the label of the password field, null = no password field */
   password: string | null;
   domain: boolean;
   tenantId: boolean;
}

/** Fields of the connection panel for an authentication method (missing = user and password) */
export function authFields (authType?: string): AuthFields {
   switch (authType) {
      case 'ntlm':
         return { user: 'connection.user', password: 'connection.password', domain: true, tenantId: false };
      case 'entra-default': // Azure CLI, environment variables, managed identity...: nothing to type
         return { user: null, password: null, domain: false, tenantId: false };
      case 'entra-service-principal':
         return { user: 'connection.clientId', password: 'connection.clientSecret', domain: false, tenantId: true };
      default:
         return { user: 'connection.user', password: 'connection.password', domain: false, tenantId: false };
   }
}

/** Microsoft Entra ID methods: the connection is always encrypted */
export const isEntraAuth = (authType?: string) => !!authType?.startsWith('entra-');
