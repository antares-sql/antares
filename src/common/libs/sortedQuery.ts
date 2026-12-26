import { ClientCode, QueryResult, TableField } from 'common/interfaces/antares';

import { removeComments, scanSql } from './sqlScanner';
import { compareVersions } from './versionUtils';

/**
 * A query of a query tab sorted by a column of its result, run again by the database: the tab may show only
 * the first rows (#771), so sorting them in the app would not give the first rows in that order.
 * The query is changed as little as possible: an ORDER BY is added or replaced, and the query becomes a subquery
 * only when it limits its rows (sorting it again would pick other rows).
 */

interface Word {
   word: string;
   start: number;
}

/** Words outside parentheses, strings, quoted identifiers and comments (not the ones after a dot: table.order) */
function topLevelWords (sql: string, dbType: ClientCode): Word[] {
   const words: Word[] = [];
   let depth = 0;

   for (const segment of scanSql(sql, dbType)) {
      if (segment.type !== 'code') continue;

      const text = sql.slice(segment.start, segment.end);
      for (const match of text.matchAll(/[A-Za-z_][\w$]*|[()]/g)) {
         if (match[0] === '(') depth++;
         else if (match[0] === ')') depth--;
         else if (depth === 0 && text[match.index - 1] !== '.')
            words.push({ word: match[0].toUpperCase(), start: segment.start + match.index });
      }
   }

   return words;
}

/** Clauses after which the query can't be sorted again (SELECT ... INTO creates a table, FOR UPDATE locks rows, ...) */
const UNSORTABLE = new Set(['INTO', 'FOR', 'OPTION', 'PROCEDURE', 'LOCK']);
/** Clauses limiting the rows: the query is sorted as a subquery */
const LIMITING = new Set(['LIMIT', 'OFFSET', 'FETCH', 'ROWS']);
/** Words after SELECT that limit the rows (TOP of SQL Server, FIRST and SKIP of Firebird) */
const LIMITING_AFTER_SELECT = new Set(['TOP', 'FIRST', 'SKIP']);

/** The columns of the result of the query as written, and the version of the server */
interface WrittenResult {
   columns: Pick<TableField, 'alias' | 'orgName'>[];
   version?: string;
}

/** Longest column name of the engines that want the names of the columns of a subquery */
const MAX_NAME_LENGTH: Partial<Record<ClientCode, number>> = { mssql: 128, mysql: 64, maria: 64, firebird: 63 };

/** Whether the engine refuses the query as a subquery, unless its columns are given other names */
function needsColumnNames (columns: WrittenResult['columns'], dbType: ClientCode): boolean {
   // Firebird refuses the expressions without an alias, and its results don't tell which ones they are
   if (dbType === 'firebird') return true;
   if (!MAX_NAME_LENGTH[dbType]) return false;
   if (dbType === 'mssql' && columns.some(({ orgName }) => !orgName)) return true;

   // The clients already add a number to the names repeated in the same table (id_2)
   const names = columns.map(({ alias }) => (alias ?? '').toLowerCase());
   const unique = new Set(names);
   return unique.size < names.length || names.some(name => /_\d+$/.test(name) && unique.has(name.replace(/_\d+$/, '')));
}

/** Column list of a subquery: the names of the result, unique whatever their case */
function columnList (columns: WrittenResult['columns'], dbType: ClientCode): string {
   const max = MAX_NAME_LENGTH[dbType];
   const used = new Set<string>();
   const names = columns.map(({ alias }, i) => {
      const name = alias?.slice(0, max).trim() || `column${i + 1}`;
      let unique = name;
      for (let n = 2; used.has(unique.toLowerCase()); n++)
         unique = `${name.slice(0, max - `_${n}`.length)}_${n}`;
      used.add(unique.toLowerCase());

      if (dbType === 'mssql') return `[${unique.replace(/]/g, ']]')}]`;
      if (dbType === 'firebird') return `"${unique.replace(/"/g, '""')}"`;
      return `\`${unique.replace(/`/g, '``')}\``;
   });
   return `(${names.join(', ')})`;
}

/**
 * The query sorted by the result column at `position` (1-based), or null when it can't be sorted:
 * not a single SELECT (or WITH ... SELECT) statement.
 * `written`: the result of the query as written; without it, columns with the same name are not handled.
 */
export function sortedQuery (sql: string, dbType: ClientCode, position: number, direction: 'asc' | 'desc', written?: WrittenResult): string | null {
   const body = removeComments(sql, dbType).trim().replace(/[;\s]+$/, '');
   const words = topLevelWords(body, dbType);
   if (!words.length || !['SELECT', 'WITH'].includes(words[0].word)) return null;
   if (words.some(({ word }) => UNSORTABLE.has(word))) return null;

   const orderBy = `ORDER BY ${position} ${direction.toUpperCase()}`;
   const isLimited = words.some(({ word }, i) =>
      LIMITING.has(word) ||
      (LIMITING_AFTER_SELECT.has(word) && ['SELECT', 'DISTINCT', 'ALL'].includes(words[i - 1]?.word)) ||
      // PostgreSQL DISTINCT ON needs an ORDER BY starting with its expressions
      (word === 'ON' && words[i - 1]?.word === 'DISTINCT')
   );

   if (isLimited) {
      // SQL Server doesn't accept a WITH inside a subquery
      if (dbType === 'mssql' && words[0].word === 'WITH') return null;
      if (!written || !needsColumnNames(written.columns, dbType))
         return `SELECT * FROM (\n${body}\n) antares_sorted ${orderBy}`;

      if (dbType === 'mysql' || dbType === 'maria') {
         // No WITH before MySQL 8: a UNION accepts the same name twice, but changes some types
         if (written.version && compareVersions(written.version, '8') < 0)
            return `(${body})\nUNION ALL (SELECT ${written.columns.map(() => 'NULL').join(', ')} FROM DUAL WHERE FALSE) ${orderBy}`;
         // MariaDB has no column list for a subquery
         return `WITH antares_sorted ${columnList(written.columns, dbType)} AS (\n${body}\n)\nSELECT * FROM antares_sorted ${orderBy}`;
      }

      return `SELECT * FROM (\n${body}\n) antares_sorted ${columnList(written.columns, dbType)} ${orderBy}`;
   }

   const order = words.findIndex(({ word }, i) => word === 'ORDER' && words[i + 1]?.word === 'BY');
   if (order !== -1)
      return `${body.slice(0, words[order].start).trimEnd()}\n${orderBy}`;

   return `${body}\n${orderBy}`;
}

/** What a result says of its columns, and the key of each one in its rows (null: rows without all of them) */
export interface ResultColumns extends Pick<QueryResult, 'fields' | 'keys'> {
   rowKeys: string[] | null;
}

export function resultColumns ({ fields = [], keys, rows }: Pick<QueryResult, 'fields' | 'keys' | 'rows'>): ResultColumns {
   const row = rows?.[0] ?? {};
   const used = new Set<string>();
   const rowKeys = fields.map(({ alias, name, table, tableAlias }) => {
      const key = [tableAlias, table, undefined]
         .map(prefix => `${prefix === undefined ? '' : `${prefix ?? ''}.`}${alias ?? name}`)
         .find(key => key in row && !used.has(key));
      used.add(key);
      return key;
   });
   return { fields, keys, rowKeys: rowKeys.includes(undefined) ? null : rowKeys };
}

/**
 * The rows of a sorted query with the columns of the query as written: as a subquery it has other tables and types,
 * and other names for the columns with the same one (id_2, id:1). Left as it is if they can't be matched.
 */
export function withWrittenColumns<T extends Pick<QueryResult, 'fields' | 'keys' | 'rows'>> (sorted: T, written: ResultColumns): T {
   if (sorted.fields?.length !== written.fields.length) return sorted;
   const { fields, keys } = written;
   if (!sorted.rows.length) return { ...sorted, fields, keys };

   const { rowKeys } = resultColumns(sorted);
   if (!rowKeys || !written.rowKeys) return sorted;

   return {
      ...sorted,
      fields,
      keys,
      rows: sorted.rows.map(row => Object.fromEntries(rowKeys.map((key, i) => [written.rowKeys[i], row[key]])))
   };
}
