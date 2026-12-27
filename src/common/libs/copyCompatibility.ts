import { detectClient, resolveCustomizations } from 'common/customizations/resolve';
import { ClientCode, ServerVersion } from 'common/interfaces/antares';

import { compareVersions } from './versionUtils';

export interface CopyServer {
   client: ClientCode;
   version?: Partial<ServerVersion>;
}

/** The copy has to be written for another server: MySQL to MariaDB or the opposite, or an older version */
export function needsCompatibility (source: CopyServer, target: CopyServer): boolean {
   if (!resolveCustomizations(source.client, source.version?.number).exportCompatibility) return false;
   return detectClient(source.client, source.version) !== detectClient(target.client, target.version) ||
      (!!source.version?.number && !!target.version?.number && compareVersions(target.version.number, source.version.number) < 0);
}
