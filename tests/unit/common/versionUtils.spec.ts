import { compareVersions, isVersionInRange, parseVersion, pgVersionFromNum } from 'common/libs/versionUtils';
import { describe, expect, it } from 'vitest';

describe('parseVersion', () => {
   it.each([
      ['11.4.3', [11, 4, 3]], // MySQL/MariaDB (SHOW VARIABLES, already split on "-")
      ['10.11.6-MariaDB-0+deb12u1', [10, 11, 6]],
      ['16.4', [16, 4]], // PostgreSQL
      ['17beta1', [17]],
      ['16.0.4135.4', [16, 0, 4135, 4]], // SQL Server ProductVersion
      ['5.0.1', [5, 0, 1]], // Firebird ENGINE_VERSION
      ['3.46.1', [3, 46, 1]], // SQLite
      [' 8.0.36 ', [8, 0, 36]]
   ])('%s', (version, expected) => {
      expect(parseVersion(version)).toEqual(expected);
   });

   it.each([undefined, null, '', 'MariaDB', 'v10'])('%s is not a version', version => {
      expect(parseVersion(version)).toBeNull();
   });
});

describe('compareVersions', () => {
   it.each([
      ['10.7', '10.7.0', 0],
      ['10.7.0.0', '10.7', 0],
      ['10.11.6', '10.7', 1],
      ['11.4', '10.10', 1],
      ['10.4.32', '10.5', -1],
      ['8.0.15', '8.0.16', -1],
      ['8.0.16', '8.0.16', 0],
      ['8.4.0', '8.0.16', 1],
      ['10.11.6-MariaDB', '10.10', 1],
      ['17beta1', '17', 0],
      ['16.0.4135.4', '13.0.4001', 1]
   ] as const)('%s vs %s → %d', (a, b, expected) => {
      expect(compareVersions(a, b)).toBe(expected);
   });
});

describe('isVersionInRange', () => {
   it('matches anything without constraints', () => {
      expect(isVersionInRange(undefined, {})).toBe(true);
      expect(isVersionInRange('', {})).toBe(true);
      expect(isVersionInRange('10.4', {})).toBe(true);
   });

   it('never matches an unknown version when constrained', () => {
      expect(isVersionInRange(undefined, { minVersion: '10.7' })).toBe(false);
      expect(isVersionInRange('', { maxVersion: '8.0.16' })).toBe(false);
      expect(isVersionInRange('unknown', { minVersion: '1' })).toBe(false);
   });

   it('has an inclusive minimum and an exclusive maximum', () => {
      const range = { minVersion: '10.5', maxVersion: '11' };
      expect(isVersionInRange('10.4.99', range)).toBe(false);
      expect(isVersionInRange('10.5', range)).toBe(true);
      expect(isVersionInRange('10.11.6', range)).toBe(true);
      expect(isVersionInRange('11.0', range)).toBe(false);
   });
});

describe('pgVersionFromNum', () => {
   it.each([
      ['160004', '16.4'],
      [180000, '18.0'],
      ['110022', '11.22'],
      ['100023', '10.23'],
      ['90624', '9.6.24'],
      ['', null],
      [null, null],
      ['abc', null]
   ])('%s → %s', (num, expected) => {
      expect(pgVersionFromNum(num)).toBe(expected);
   });
});
