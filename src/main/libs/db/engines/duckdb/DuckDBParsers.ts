import { ServerVariablesResult } from 'common/interfaces/antares';

import { ErrorHints, errorMessage } from '../../core/errorLocation';
import { variablesResult } from '../../core/serverVariables';

const IDENTIFIER = '(?:"(?:[^"]|"")*"|[^\\s."(,;]+)';
const REFERENCE = `${IDENTIFIER}(?:\\.${IDENTIFIER})*`;

const VIEW_HEADER = new RegExp(`^\\s*CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMP(?:ORARY)?\\s+)?VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${REFERENCE}\\s*(\\((?:"(?:[^"]|"")*"|[^")])*\\))?\\s*AS\\s+`, 'i');
const TRIGGER_HEADER = new RegExp(`^\\s*CREATE\\s+(?:OR\\s+REPLACE\\s+)?TRIGGER\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENTIFIER}\\s+(?:BEFORE|AFTER|INSTEAD\\s+OF)\\s+(?:INSERT|DELETE|UPDATE(?:\\s+OF\\s+${IDENTIFIER}(?:\\s*,\\s*${IDENTIFIER})*)?)\\s+ON\\s+${REFERENCE}\\s+`, 'i');

const withoutTerminator = (sql: string) => sql.replace(/[;\s]+$/, '');

/** SELECT of a view. Column aliases (`CREATE VIEW v(a, b) AS`) become part of it, or saving the view would lose them */
export function parseViewSelect (sql: string, view: string): string {
   const header = VIEW_HEADER.exec(sql);
   if (!header) return withoutTerminator(sql);

   const select = withoutTerminator(sql.slice(header[0].length));
   return header[1] ? `SELECT * FROM (${select}) AS "${view.replaceAll('"', '""')}"${header[1]}` : select;
}

/** What follows the table in a CREATE TRIGGER: REFERENCING, FOR EACH and the statement to run */
export function parseTriggerBody (sql: string): string {
   const header = TRIGGER_HEADER.exec(sql);
   return withoutTerminator(header ? sql.slice(header[0].length) : sql);
}

/** `DECIMAL(10,3)` has its precision apart, any other type keeps its whole definition */
export function parseColumnType (dataType: string): { type: string; precision: number | null; scale: number | null } {
   const decimal = /^DECIMAL\((\d+),\s*(\d+)\)$/.exec(dataType);
   if (decimal) return { type: 'DECIMAL', precision: Number(decimal[1]), scale: Number(decimal[2]) };
   return { type: dataType === 'BIT' ? 'BITSTRING' : dataType, precision: null, scale: null };
}

/** Whether the parenthesis opened at the start is closed at the end */
function isWrapped (text: string): boolean {
   if (!text.startsWith('(') || !text.endsWith(')')) return false;
   let depth = 0;
   let quote = '';

   for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quote) {
         if (char === quote) quote = '';
      }
      else if (char === '\'' || char === '"') quote = char;
      else if (char === '(') depth++;
      else if (char === ')' && --depth === 0) return i === text.length - 1;
   }
   return false;
}

export function unwrapParentheses (text: string): string {
   let result = text.trim();
   while (isWrapped(result)) result = result.slice(1, -1).trim();
   return result;
}

/** Expression of a generated column as written by the user: DuckDB stores it in a cast to the type of the column */
export function parseGeneratedExpression (expression: string, type: string): string {
   const text = unwrapParentheses(expression);
   const withoutSpaces = (value: string) => value.replace(/, /g, ',');
   const end = ` AS ${withoutSpaces(type)})`;
   const cast = /^CAST\(/i.test(text) && isWrapped(text.slice(4)) && withoutSpaces(text).endsWith(end);
   // The length of the type in the expression, that can have spaces after its commas
   return cast ? unwrapParentheses(text.slice(5, text.lastIndexOf(' AS '))) : text;
}

/** Column (unquoted) or expression of an index, from an element of `duckdb_indexes().expressions` */
export function parseIndexExpression (expression: string): string {
   const text = unwrapParentheses(expression);
   return /^"(?:[^"]|"")*"$/.test(text) ? text.slice(1, -1).replaceAll('""', '"') : text;
}

/**
 * Names of the constraints, unique in the table: DuckDB ignores the names given by the user and gives
 * the same generated one to every check on the same columns.
 */
export function uniqueConstraintNames (names: string[]): string[] {
   const used = new Set<string>();
   return names.map(name => {
      let unique = name;
      for (let n = 2; used.has(unique); n++) unique = `${name}_${n}`;
      used.add(unique);
      return unique;
   });
}

export interface ColumnOrigin {
   catalog: string;
   schema: string;
   table: string;
   /** Source column of each result column: `*` for all the columns of the table, null for expressions */
   columns: (string | null)[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ast = any;

const isEmpty = (list: unknown[] | undefined) => !list?.length;

/**
 * Table and columns a query reads from, by the AST of `json_serialize_sql()`: result sets don't tell it.
 * Only for plain reads of one table: the grid edits rows with the values of these columns, so a wrong origin
 * (a join, `id * 2 AS id`, a CTE named like a table) would change other rows. null when in doubt.
 */
export function parseOrigin (ast: Ast): ColumnOrigin | null {
   const node = ast?.statements?.length === 1 ? ast.statements[0].node : null;
   const from = node?.from_table;

   if (node?.type !== 'SELECT_NODE' || from?.type !== 'BASE_TABLE') return null;
   if (!isEmpty(node.group_expressions) || !isEmpty(node.group_sets) || node.aggregate_handling !== 'STANDARD_HANDLING') return null;
   if (node.modifiers?.some((modifier: Ast) => modifier.type === 'DISTINCT_MODIFIER')) return null;
   if (!isEmpty(from.column_name_alias) || from.at_clause) return null;

   const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
   const isCte = !from.schema_name && node.cte_map?.map?.some((cte: Ast) => sameName(cte.key, from.table_name));
   if (isCte) return null;

   const columns = node.select_list.map((item: Ast): string | null | undefined => {
      if (item.type === 'STAR') {
         const isPlain = [item.exclude_list, item.replace_list, item.rename_list, item.qualified_exclude_list].every(isEmpty) && !item.columns && !item.expr;
         return isPlain ? '*' : undefined;
      }
      if (item.type !== 'COLUMN_REF') return null;

      const [first, second, ...rest] = item.column_names as string[];
      if (second === undefined) return first;
      // table.column: a longer path, or another first name, is a field of a struct
      return !rest.length && sameName(first, from.alias || from.table_name) ? second : null;
   });

   // SELECT * EXCLUDE (...): the position of the columns that follow is unknown
   if (columns.includes(undefined)) return null;
   return { catalog: from.catalog_name ?? '', schema: from.schema_name ?? '', table: from.table_name, columns };
}

/** Source column of each result column, null for expressions: [] if the result doesn't match the origin */
export function resolveColumns (origin: ColumnOrigin, tableColumns: string[], resultCount: number): (string | null)[] {
   const resolved = origin.columns.flatMap(column => {
      if (column === '*') return tableColumns;
      return [tableColumns.find(name => name.toLowerCase() === column?.toLowerCase()) ?? null];
   });
   return resolved.length === resultCount ? resolved : [];
}

/** Where a statement failed: DuckDB prints its line and a caret under the position, cutting long lines with "..." */
export function duckdbErrorHints (err: unknown): ErrorHints | null {
   const match = /LINE (\d+): ([^\n]*)\n( *)\^/.exec(errorMessage(err));
   if (!match) return null;

   const [, line, text, indent] = match;
   const position = indent.length - `LINE ${line}: `.length;
   if (position < 0) return null;

   return text.startsWith('...')
      ? { line: Number(line), near: text.slice(position).replace(/\.\.\.$/, '') }
      : { line: Number(line), column: position + 1 };
}

export interface SettingRow {
   name: string;
   value: string | null;
   description: string | null;
}

export function mapDuckDBSettings (rows: SettingRow[]): ServerVariablesResult {
   return variablesResult(
      ['name', 'value', 'description'],
      rows.map(row => ({ name: row.name, value: row.value ?? '', description: row.description ?? undefined }))
   );
}
