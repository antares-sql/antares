/**
 * Rewrites of the compatible MySQL/MariaDB dump (export option `compatibility`): the parts of a dump
 * that fail on another server version or on the other server (MySQL ↔ MariaDB).
 */

/** SQL modes known to both MySQL 8+ and MariaDB (no removed modes such as NO_AUTO_CREATE_USER, no server-only ones) */
export const PORTABLE_SQL_MODES = new Set([
   'ALLOW_INVALID_DATES',
   'ANSI',
   'ANSI_QUOTES',
   'ERROR_FOR_DIVISION_BY_ZERO',
   'HIGH_NOT_PRECEDENCE',
   'IGNORE_SPACE',
   'NO_AUTO_VALUE_ON_ZERO',
   'NO_BACKSLASH_ESCAPES',
   'NO_DIR_IN_CREATE',
   'NO_ENGINE_SUBSTITUTION',
   'NO_UNSIGNED_SUBTRACTION',
   'NO_ZERO_DATE',
   'NO_ZERO_IN_DATE',
   'ONLY_FULL_GROUP_BY',
   'PAD_CHAR_TO_FULL_LENGTH',
   'PIPES_AS_CONCAT',
   'REAL_AS_FLOAT',
   'STRICT_ALL_TABLES',
   'STRICT_TRANS_TABLES',
   'TRADITIONAL'
]);

/** Comma separated SQL mode without the modes other servers reject */
export const portableSqlMode = (mode: string) => (mode || '')
   .split(',')
   .filter(m => PORTABLE_SQL_MODES.has(m.trim().toUpperCase()))
   .join(',');

const COLLATE_CLAUSE = /(\bCOLLATE\s*=?\s*)(\w+)/gi;
/** UCA 9.0.0 collations of MySQL 8 (utf8mb4_0900_ai_ci, utf8mb4_de_0900_ai_ci) and UCA 14 of MariaDB 11 (utf8mb4_uca1400_ai_ci, uca1400_ai_ci) */
const SERVER_SPECIFIC_COLLATION = /(^|_)(0900|uca1400)(_|$)/i;

/**
 * Collations known only to newer MySQL or MariaDB versions become utf8mb4_unicode_ci (utf8mb4_bin for binary ones).
 * Only names after COLLATE are rewritten, never string literals.
 */
export const portableCollations = (sql: string) => sql.replace(COLLATE_CLAUSE, (match, clause: string, name: string) => {
   if (!SERVER_SPECIFIC_COLLATION.test(name)) return match;

   const charset = /^utf8mb3_/i.test(name) ? 'utf8mb3' : 'utf8mb4';
   return `${clause}${charset}_${/_bin$/i.test(name) ? 'bin' : 'unicode_ci'}`;
});

const CONDITIONAL_COMMENT = /(\s*)\/\*!(\d{5})\s?([\s\S]*?)\s*\*\//g;

/**
 * Conditional comments of SHOW CREATE TABLE (/*!80003 SRID 0 *\/, /*!50100 PARTITION BY ... *\/): the MySQL 8-only
 * ones are dropped (MariaDB, whose version numbers are higher, would run them), the older ones become plain SQL
 */
export const portableConditionalComments = (sql: string) => sql.replace(CONDITIONAL_COMMENT, (_match, space: string, version: string, body: string) =>
   Number(version) >= 80000 ? '' : `${space}${body}`
);

const ACCOUNT_PART = '(?:`(?:[^`]|``)*`|\'(?:[^\'\\\\]|\'\'|\\\\.)*\'|[\\w.$%:-]+)';
const DEFINER_CLAUSE = new RegExp(`\\bDEFINER\\s*=\\s*(?:CURRENT_USER(?:\\(\\))?|${ACCOUNT_PART}@${ACCOUNT_PART})\\s*`, 'i');

/** Removes the DEFINER=user@host clause (the user may not exist on the target server): the importing user becomes the definer */
export const stripDefiner = (sql: string) => sql.replace(DEFINER_CLAUSE, '');
