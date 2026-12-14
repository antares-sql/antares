import customizations from 'common/customizations';
import { ClientCode, TypesGroup } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { compareVersions, isVersionInRange, parseVersion } from 'common/libs/versionUtils';

/** Types available on a server version; groups left empty are removed */
export const filterDataTypes = (dataTypes: TypesGroup[], version?: string): TypesGroup[] =>
   dataTypes
      .map(group => ({ ...group, types: group.types.filter(type => isVersionInRange(version, type)) }))
      .filter(group => group.types.length);

/**
 * Customizations for a server version: the `versionOverrides` in range are applied in order
 * over the base (shallow merge) and the data types outside their version range are removed.
 * With an unknown version only the base set is returned. Never mutates `customizations`.
 */
export const applyVersion = (customizations: Customizations, version?: string): Customizations => {
   const { versionOverrides = [], ...base } = customizations;

   const resolved: Customizations = versionOverrides
      .filter(override => isVersionInRange(version, override))
      .reduce((acc, override) => ({ ...acc, ...override.customizations }), { ...base });

   return {
      ...resolved,
      dataTypes: filterDataTypes(resolved.dataTypes || [], version)
   };
};

/**
 * Client of a MySQL/MariaDB connection according to the server: `flavor` comes from the
 * `version` variable (always contains "MariaDB" on MariaDB), `name` (`version_comment`,
 * customized by distributions) is only a fallback. Unrecognized servers keep the saved client.
 */
export const detectClient = (client: ClientCode, version?: { name?: string; flavor?: string }): ClientCode => {
   if (!['mysql', 'maria'].includes(client) || !version) return client;
   if (version.flavor === 'maria' || version.flavor === 'mysql') return version.flavor;

   const name = typeof version.name === 'string' ? version.name : '';
   if (/maria/i.test(name)) return 'maria';
   if (/mysql/i.test(name)) return 'mysql';
   return client;
};

/** Customizations of a client for a server version (see applyVersion) */
export const resolveCustomizations = (client: ClientCode, version?: string): Customizations =>
   applyVersion(customizations[client], version);

/** Whether the server is older than the oldest supported version (unknown versions are not) */
export const isUnsupportedVersion = (customizations: Customizations, version?: string): boolean =>
   !!customizations.minSupportedVersion && !!parseVersion(version) && compareVersions(version, customizations.minSupportedVersion) < 0;
