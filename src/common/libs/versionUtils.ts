/**
 * Version comparison for database servers. Server versions are not valid semver
 * (`10.11.6-MariaDB`, `16.0.4135.4`, `17beta1`): only the leading numeric segments count.
 */

export interface VersionRange {
   /** Inclusive */
   minVersion?: string;
   /** Exclusive */
   maxVersion?: string;
}

/** Numeric segments of a version (`10.11.6-MariaDB` → [10, 11, 6]), null if it does not start with a number */
export const parseVersion = (version: string | undefined | null): number[] | null => {
   if (typeof version !== 'string') return null;
   const match = version.trim().match(/^\d+(\.\d+)*/);
   return match ? match[0].split('.').map(Number) : null;
};

/**
 * Compares two versions segment by segment; missing segments are 0 (`10.7` == `10.7.0`).
 * Unparsable versions are treated as `0`.
 */
export const compareVersions = (a: string, b: string): -1 | 0 | 1 => {
   const left = parseVersion(a) || [0];
   const right = parseVersion(b) || [0];
   const length = Math.max(left.length, right.length);

   for (let i = 0; i < length; i++) {
      const diff = (left[i] || 0) - (right[i] || 0);
      if (diff !== 0) return diff > 0 ? 1 : -1;
   }

   return 0;
};

/**
 * Whether a version falls in a range. Elements without constraints always match; constrained
 * ones never match an unknown or unparsable version (only the base set is shown then).
 */
export const isVersionInRange = (version: string | undefined | null, range: VersionRange): boolean => {
   const { minVersion, maxVersion } = range;
   if (!minVersion && !maxVersion) return true;
   if (!parseVersion(version)) return false;

   if (minVersion && compareVersions(version, minVersion) < 0) return false;
   if (maxVersion && compareVersions(version, maxVersion) >= 0) return false;

   return true;
};

/**
 * PostgreSQL `server_version_num` as a version: `160004` → `16.4`, `90624` → `9.6.24`
 * (before 10 the minor version had two digits). Null if it is not a number.
 */
export const pgVersionFromNum = (num: string | number | undefined | null): string | null => {
   const value = Number(num);
   if (!Number.isInteger(value) || value <= 0) return null;

   const major = Math.floor(value / 10000);
   if (major >= 10) return `${major}.${value % 10000}`;
   return `${major}.${Math.floor(value / 100) % 100}.${value % 100}`;
};

/** Version that decides the available features of a server (Azure SQL reports an old number) */
export const featuresVersion = (version?: { number?: string; featuresVersion?: string } | null): string | undefined =>
   version?.featuresVersion ?? version?.number;
