import { ClientCode, QueryResult, TableField } from 'common/interfaces/antares';

import { removeComments, scanSql } from './sqlScanner';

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

/** Column list of a SQL Server subquery: every column needs a name, unique whatever its case */
function columnList (names: string[]): string {
   const used = new Set<string>();
   const unique = names.map(name => {
      let result = name;
      for (let n = 2; used.has(result.toLowerCase()); n++)
         result = `${name}_${n}`;
      used.add(result.toLowerCase());
      return `[${result.replace(/]/g, ']]')}]`;
   });
   return ` (${unique.join(', ')})`;
}

/**
 * The query sorted by the result column at `position` (1-based), or null when it can't be sorted:
 * not a single SELECT (or WITH ... SELECT) statement.
 * `columnNames`: names of the columns of the result, when some have none in the query or the same one.
 */
export function sortedQuery (sql: string, dbType: ClientCode, position: number, direction: 'asc' | 'desc', columnNames?: string[]): string | null {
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
      // ...nor columns without a name, or with the same one
      const columns = dbType === 'mssql' && columnNames?.length ? columnList(columnNames) : '';
      return `SELECT * FROM (\n${body}\n) antares_sorted${columns} ${orderBy}`;
   }

   const order = words.findIndex(({ word }, i) => word === 'ORDER' && words[i + 1]?.word === 'BY');
   if (order !== -1)
      return `${body.slice(0, words[order].start).trimEnd()}\n${orderBy}`;

   return `${body}\n${orderBy}`;
}

type NamedField = Pick<TableField, 'name' | 'alias'>;

/**
 * The result of a sorted query with the column names of the query as written: in a subquery the columns
 * with the same name get others (id_2, id:1). Left as it is if two columns of its rows would become one.
 */
export function restoreColumnNames<T extends Pick<QueryResult, 'fields' | 'rows'>> (result: T, written: NamedField[]): T {
   const { fields } = result;
   if (fields.length !== written.length) return result;
   if (fields.every((field, i) => field.name === written[i].name && field.alias === written[i].alias)) return result;

   const firstRow = result.rows[0] ?? {};
   const newKeys = new Map<string, string>();
   fields.forEach((field, i) => {
      const prefix = [`${field.table}.`, `${field.tableAlias}.`, ''].find(prefix => `${prefix}${field.alias}` in firstRow);
      if (prefix !== undefined) newKeys.set(`${prefix}${field.alias}`, `${prefix}${written[i].alias}`);
   });

   const keys = Object.keys(firstRow).map(key => [key, newKeys.get(key) ?? key]);
   if (new Set(keys.map(([, newKey]) => newKey)).size !== keys.length) return result;

   return {
      ...result,
      fields: fields.map((field, i) => ({ ...field, name: written[i].name, alias: written[i].alias })),
      rows: result.rows.map(row => Object.fromEntries(keys.map(([key, newKey]) => [newKey, row[key]])))
   };
}
