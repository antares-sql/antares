import customizations from 'common/customizations';
import { ClientCode, TypesGroup } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { isVersionInRange } from 'common/libs/versionUtils';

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

/** Customizations of a client for a server version (see applyVersion) */
export const resolveCustomizations = (client: ClientCode, version?: string): Customizations =>
   applyVersion(customizations[client], version);
