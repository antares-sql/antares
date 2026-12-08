import customizations from 'common/customizations';
import { applyVersion, detectClient, filterDataTypes, isUnsupportedVersion, resolveCustomizations } from 'common/customizations/resolve';
import { TypesGroup } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { describe, expect, it } from 'vitest';

const type = (name: string, range: { minVersion?: string; maxVersion?: string } = {}) =>
   ({ name, length: false, scale: false, collation: false, unsigned: false, zerofill: false, ...range });

const catalog: TypesGroup[] = [
   { group: 'string', types: [type('VARCHAR'), type('OLD', { maxVersion: '2' })] },
   { group: 'new', types: [type('NEW', { minVersion: '2' })] }
];

const typeNames = (groups: TypesGroup[]) => groups.flatMap(group => group.types.map(t => t.name));

describe('filterDataTypes', () => {
   it('keeps the types in range and drops empty groups', () => {
      expect(filterDataTypes(catalog, '1.5')).toEqual([{ group: 'string', types: [type('VARCHAR'), type('OLD', { maxVersion: '2' })] }]);
      expect(typeNames(filterDataTypes(catalog, '2.0'))).toEqual(['VARCHAR', 'NEW']);
   });

   it('keeps only unversioned types with an unknown version', () => {
      expect(typeNames(filterDataTypes(catalog, undefined))).toEqual(['VARCHAR']);
   });
});

describe('applyVersion', () => {
   const base: Customizations = {
      elementsWrapper: '"',
      stringsWrapper: '\'',
      tableCheck: true,
      routines: false,
      dataTypes: catalog,
      versionOverrides: [
         { maxVersion: '2', customizations: { tableCheck: false } },
         { minVersion: '3', customizations: { routines: true } },
         { minVersion: '3.5', customizations: { routines: false } }
      ]
   };

   it('applies the overrides in range, in order', () => {
      expect(applyVersion(base, '1.9')).toMatchObject({ tableCheck: false, routines: false });
      expect(applyVersion(base, '2')).toMatchObject({ tableCheck: true, routines: false });
      expect(applyVersion(base, '3.1')).toMatchObject({ tableCheck: true, routines: true });
      expect(applyVersion(base, '4')).toMatchObject({ tableCheck: true, routines: false });
   });

   it('applies no override with an unknown version', () => {
      expect(applyVersion(base, undefined)).toMatchObject({ tableCheck: true, routines: false });
   });

   it('does not return the overrides', () => {
      expect(applyVersion(base, '3')).not.toHaveProperty('versionOverrides');
   });

   it('does not mutate the base', () => {
      const snapshot = structuredClone(base);
      applyVersion(base, '1');
      applyVersion(base, '4');
      expect(base).toEqual(snapshot);
   });
});

describe('resolveCustomizations', () => {
   it.each([
      ['8.0.15', false],
      ['5.7.44', false],
      ['8.0.16', true],
      ['8.4.3', true],
      [undefined, true]
   ])('mysql %s → tableCheck %s', (version, expected) => {
      expect(resolveCustomizations('mysql', version).tableCheck).toBe(expected);
   });

   it.each(['10.3.39', '10.6.20', '11.4.3'])('maria %s does not inherit the MySQL overrides', version => {
      expect(resolveCustomizations('maria', version).tableCheck).toBe(true);
   });

   it('does not mutate the imported customizations', () => {
      const snapshot = structuredClone(customizations);
      for (const client of Object.keys(customizations) as (keyof typeof customizations)[]) {
         for (const version of [undefined, '1', '8.0.15', '10.4', '11.4', '99']) {
            const resolved = resolveCustomizations(client, version);
            resolved.dataTypes.forEach(group => group.types.pop());
         }
      }
      expect(customizations).toEqual(snapshot);
   });
});

describe('detectClient', () => {
   it.each([
      ['mysql', { name: 'mariadb.org binary distribution', flavor: 'maria' }, 'maria'],
      ['mysql', { name: 'Debian 12', flavor: 'maria' }, 'maria'],
      ['maria', { name: 'MySQL Community Server - GPL' }, 'mysql'],
      ['mysql', { name: 'MariaDB Server' }, 'maria'],
      ['maria', { name: 'Source distribution' }, 'maria'],
      ['mysql', { name: 'Percona Server (GPL), Release 32' }, 'mysql'],
      ['mysql', undefined, 'mysql'],
      ['maria', null, 'maria'],
      ['pg', { name: 'MariaDB' }, 'pg'],
      ['mssql', { name: 'Microsoft SQL Server 2022' }, 'mssql']
   ] as const)('%s + %j → %s', (client, version, expected) => {
      expect(detectClient(client, version)).toBe(expected);
   });
});

describe('MariaDB versioned types', () => {
   const versioned = ['UUID', 'INET4', 'INET6'];
   const available = (client: 'mysql' | 'maria', version?: string) =>
      typeNames(resolveCustomizations(client, version).dataTypes).filter(name => versioned.includes(name));

   it.each([
      ['10.4.34', []],
      ['10.5.27', ['INET6']],
      ['10.7.8', ['INET6', 'UUID']],
      ['10.10.7', ['INET4', 'INET6', 'UUID']],
      ['11.4.3', ['INET4', 'INET6', 'UUID']],
      [undefined, []]
   ])('maria %s → %j', (version, expected) => {
      expect(available('maria', version)).toEqual(expected);
   });

   it.each(['5.7.44', '8.4.3', '11.4.3', undefined])('mysql %s → none', version => {
      expect(available('mysql', version)).toEqual([]);
   });

   it('keeps the MySQL types and the "other" and "unknown" groups last', () => {
      const groups = resolveCustomizations('maria', '11.4').dataTypes.map(group => group.group);
      expect(groups.slice(-4)).toEqual(['network', 'uuid', 'other', 'unknown']);
      expect(typeNames(resolveCustomizations('maria', '10.3').dataTypes)).toEqual(typeNames(resolveCustomizations('mysql', '8.4').dataTypes));
   });
});

describe('VECTOR', () => {
   const hasVector = (client: 'mysql' | 'maria', version: string) =>
      typeNames(resolveCustomizations(client, version).dataTypes).includes('VECTOR');

   it.each([
      ['mysql', '8.4.3', false],
      ['mysql', '9.0.0', true],
      ['maria', '11.4.3', false],
      ['maria', '11.7.2', true]
   ] as const)('%s %s → %s', (client, version, expected) => {
      expect(hasVector(client, version)).toBe(expected);
   });
});

describe('SQL Server 2025 types', () => {
   const names = (version: string) => typeNames(resolveCustomizations('mssql', version).dataTypes);

   it.each([
      ['16.0.4135.4', false], // 2022
      ['17.0.1000.7', true], // 2025
      ['999', true] // Azure SQL (featuresVersion)
   ])('%s → %s', (version, expected) => {
      expect(names(version).includes('JSON')).toBe(expected);
      expect(names(version).includes('VECTOR')).toBe(expected);
   });
});

describe('generated columns', () => {
   it.each([
      ['pg', '11.16', false, []],
      ['pg', '12.0', true, ['STORED']],
      ['pg', '18.1', true, ['VIRTUAL', 'STORED']],
      ['mysql', '5.7.44', true, ['VIRTUAL', 'STORED']],
      ['maria', '10.3.39', true, ['VIRTUAL', 'STORED']],
      ['firebird', '3.0.14', true, ['VIRTUAL']],
      ['mssql', '14.0.3570.2', true, ['VIRTUAL', 'STORED']]
   ] as const)('%s %s → %s %j', (client, version, enabled, storages) => {
      const { generatedColumns, generatedStorages } = resolveCustomizations(client, version);
      expect(generatedColumns).toBe(enabled);
      expect(generatedStorages).toEqual(storages);
   });
});

describe('PostgreSQL types', () => {
   it.each([
      ['11.16', false],
      ['12.0', true]
   ])('JSONPATH on %s → %s', (version, expected) => {
      expect(typeNames(resolveCustomizations('pg', version).dataTypes).includes('JSONPATH')).toBe(expected);
   });
});

describe('isUnsupportedVersion', () => {
   it.each([
      ['mysql', '5.6.51', true],
      ['mysql', '5.7.44', false],
      ['maria', '10.2.44', true],
      ['maria', '10.3.39', false],
      ['pg', '10.23', true],
      ['pg', '11.22', false],
      ['mssql', '13.0.4001.0', true], // 2016 SP1
      ['mssql', '14.0.3456.2', false], // 2017
      ['mssql', '999', false], // Azure SQL
      ['firebird', '2.5.9', true],
      ['firebird', '3.0.12', false],
      ['sqlite', '3.0.0', false],
      ['mysql', undefined, false],
      ['mysql', 'unknown', false]
   ] as const)('%s %s → %s', (client, version, expected) => {
      expect(isUnsupportedVersion(resolveCustomizations(client, version), version)).toBe(expected);
   });
});

/**
 * Customizations read from `customizations[client]` instead of `workspace.customizations` (no server
 * version there: connection panels, literal escaping, filters, editors of closed connections...).
 * A version override of one of them would be ignored: move the reading to the workspace first.
 */
const STATIC_KEYS = [
   // Connection panels and connection list (before connecting)
   'authTypes', 'connectionSchema', 'connectionString', 'database', 'defaultDatabase', 'defaultPort', 'defaultUser',
   'fileConnection', 'readOnlyMode', 'showTableSizeOption', 'singleConnectionMode', 'sshConnection', 'sslConnection',
   'connectionIcon', 'preview',
   // common/libs/sqlUtils, routineCalls, renderer/libs/tableFilters, WorkspaceTabTableFilters
   'stringsWrapper', 'stringsPrefix', 'blobLiteral', 'elementsWrapper', 'procedureCall', 'functionCall', 'operators',
   // ModalHistory, ScratchpadNote
   'sqlDialect',
   // Resolved before the overrides are applied
   'minSupportedVersion', 'versionOverrides'
];

describe('version overrides', () => {
   it.each(Object.keys(customizations) as (keyof typeof customizations)[])('%s does not override statically read customizations', client => {
      const overridden = (customizations[client].versionOverrides ?? []).flatMap(override => Object.keys(override.customizations));
      expect(overridden.filter(key => STATIC_KEYS.includes(key))).toEqual([]);
   });
});
