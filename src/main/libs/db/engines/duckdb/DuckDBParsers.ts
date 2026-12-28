import { ServerVariablesResult } from 'common/interfaces/antares';

import { ErrorHints, errorMessage } from '../../core/errorLocation';
import { variablesResult } from '../../core/serverVariables';

const IDENTIFIER = '(?:"(?:[^"]|"")*"|[^\\s."(,;]+)';
const REFERENCE = `${IDENTIFIER}(?:\\.${IDENTIFIER})*`;

const VIEW_HEADER = new RegExp(`^\\s*CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMP(?:ORARY)?\\s+)?VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${REFERENCE}\\s*(\\((?:"(?:[^"]|"")*"|[^")])*\\))?\\s*AS\\s+`, 'i');
const TRIGGER_HEADER = new RegExp(`^\\s*CREATE\\s+(?:OR\\s+REPLACE\\s+)?TRIGGER\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENTIFIER}\\s+(?:BEFORE|AFTER|INSTEAD\\s+OF)\\s+(?:INSERT|DELETE|UPDATE(?:\\s+OF\\s+${IDENTIFIER}(?:\\s*,\\s*${IDENTIFIER})*)?)\\s+ON\\s+${REFERENCE}\\s+`, 'i');

const TABLE_HEADER = new RegExp(`^\\s*CREATE\\s+(?:TEMP(?:ORARY)?\\s+)?TABLE\\s+${REFERENCE}\\s*\\(`, 'i');
const COLLATED_COLUMN = new RegExp(`^\\s*(${IDENTIFIER})\\s+VARCHAR\\s+COLLATE\\s+(${REFERENCE})`, 'i');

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

/** Table functions that read nothing outside the database */
const INSIDE_TABLE_FUNCTIONS = new Set(['range', 'generate_series', 'unnest']);

/**
 * What a query would read outside the database while DuckDB only plans it, by the AST of `json_serialize_sql()`:
 * DuckDB binds table functions (read_csv, glob, read_text...) and file names in FROM ('data.csv') by reading the files
 * or URLs. Null when it reads only tables; a reason otherwise, also when the AST is not a query (only SELECT has one).
 */
export function outsideRead (ast: Ast): string | null {
   if (!ast || ast.error || !Array.isArray(ast.statements)) return ast?.error_message || 'not a query';
   const stack: Ast[] = [ast.statements];
   while (stack.length) {
      const item = stack.pop();
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item)) {
         stack.push(...item);
         continue;
      }
      if (item.type === 'TABLE_FUNCTION') {
         const name = String(item.function?.function_name ?? '').toLowerCase();
         if (!INSIDE_TABLE_FUNCTIONS.has(name)) return `${name || 'a table function'} reads outside the database`;
      }
      if (item.type === 'BASE_TABLE' && !item.schema_name && !item.catalog_name && /[./\\:]/.test(String(item.table_name ?? '')))
         return 'a file name in FROM reads outside the database';
      stack.push(...Object.values(item));
   }
   return null;
}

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

export interface MacroParam {
   name: string;
   /** null when the parameter has no declared type */
   type: string | null;
   default?: string;
}

/** One of the definitions of a macro: it can have several, with different parameters */
export interface MacroOverload {
   parameters: MacroParam[];
   body: string;
}

/** Position of the first comma or closing parenthesis out of quotes and brackets */
function endOfArgument (text: string, start: number): number {
   let depth = 0;
   let quote = '';

   for (let i = start; i < text.length; i++) {
      const char = text[i];
      if (quote) {
         if (char === quote) quote = '';
      }
      else if (char === '\'' || char === '"') quote = char;
      else if ('([{'.includes(char)) depth++;
      else if (depth && ')]}'.includes(char)) depth--;
      else if (!depth && (char === ',' || char === ')')) return i;
   }
   return -1;
}

/**
 * Default values of the parameters of a macro. The catalog doesn't have them: DuckDB lists them only in the error of a call
 * with wrong arguments, `Candidate macros:\n\tname(a, b INTEGER := 5)`, one line per overload. Names are not quoted there,
 * so it's read with the parameters known from the catalog. null when it doesn't match them.
 */
export function parseMacroDefaults (message: string, macro: string, overloads: Omit<MacroParam, 'default'>[][]): MacroParam[][] | null {
   const header = /Candidate macros:\n/.exec(message);
   if (!header) return null;

   let position = header.index + header[0].length;
   const accept = (text: string) => {
      if (!message.startsWith(text, position)) return false;
      position += text.length;
      return true;
   };

   const result: MacroParam[][] = [];
   for (const parameters of overloads) {
      if (!accept('\t') || !(accept(`"${macro.replaceAll('"', '""')}"(`) || accept(`${macro}(`))) return null;

      const parsed: MacroParam[] = [];
      for (const [i, parameter] of parameters.entries()) {
         if (i && !accept(', ')) return null;
         if (!accept(parameter.name) || (parameter.type && !accept(` ${parameter.type}`))) return null;
         if (!accept(' := ')) {
            parsed.push(parameter);
            continue;
         }
         const end = endOfArgument(message, position);
         if (end === -1) return null;
         parsed.push({ ...parameter, default: message.slice(position, end) });
         position = end;
      }
      if (!accept(')')) return null;
      accept('\n');
      result.push(parsed);
   }
   return result;
}

/** Collations of the columns, from the CREATE TABLE of the catalog: duckdb_columns() doesn't have them */
export function parseCollations (sql: string): Map<string, string> {
   const collations = new Map<string, string>();
   const header = TABLE_HEADER.exec(sql);
   if (!header) return collations;

   for (let start = header[0].length, end; (end = endOfArgument(sql, start)) !== -1; start = end + 1) {
      const column = COLLATED_COLUMN.exec(sql.slice(start, end));
      if (column) collations.set(column[1].startsWith('"') ? column[1].slice(1, -1).replaceAll('""', '"') : column[1], column[2]);
      if (sql[end] === ')') break;
   }
   return collations;
}

/** What follows the name in the CREATE MACRO: `(a, b := 5) AS a + b`, with every overload */
export function macroSql (overloads: MacroOverload[], isTable: boolean, quoteName: (name: string) => string): string {
   return overloads.map(({ parameters, body }) => {
      const params = parameters
         .map(({ name, type, default: value }) => [quoteName(name), type && ` ${type}`, value !== undefined && ` := ${value}`].filter(Boolean).join(''))
         .join(', ');
      const unwrapped = unwrapParentheses(body);
      if (isTable) return `(${params}) AS TABLE\n${overloads.length > 1 ? `(${unwrapped})` : unwrapped}`;
      // A scalar subquery needs its parentheses
      return `(${params}) AS ${/^(SELECT|WITH|FROM|VALUES|PIVOT|UNPIVOT|DESCRIBE|SUMMARIZE)\b/i.test(unwrapped) ? `(${unwrapped})` : unwrapped}`;
   }).join(',\n');
}

/** Whether a definition like `(a) AS TABLE SELECT ...` makes a table macro */
export function isTableMacro (sql: string): boolean {
   const text = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, match => /^['"]/.test(match) ? 'x' : ' ').trim();
   let depth = 0;
   for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')' && --depth === 0) return /^\s*AS\s+TABLE\b/i.test(text.slice(i + 1));
   }
   return false;
}

const NEXTVAL = /\bnextval\('((?:[^']|'')+)'\)/gi;

/** Parts of a name like `"my schema".seq` */
const nameParts = (name: string) => [...name.matchAll(/"((?:[^"]|"")*)"|[^."]+/g)].map(([text, quoted]) => quoted?.replaceAll('""', '"') ?? text);

/** Changes the names of the sequences in the nextval() calls of an expression */
export function replaceSequences (expression: string, replace: (parts: string[], name: string) => string): string {
   return expression.replace(NEXTVAL, (_, text: string) => {
      const name = text.replaceAll('\'\'', '\'');
      return `nextval('${replace(nameParts(name), name).replaceAll('\'', '\'\'')}')`;
   });
}

/** Whether the expression takes values from a sequence: a name without schema is of the schema of the table */
export function usesSequence (expression: string, { catalog, schema, name }: { catalog: string; schema: string; name: string }, tableSchema: string): boolean {
   let isUsed = false;
   const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

   replaceSequences(expression, (parts, text) => {
      const [sequence, sequenceSchema = tableSchema, sequenceCatalog = catalog] = [...parts].reverse();
      if (same(sequence, name) && same(sequenceSchema, schema) && same(sequenceCatalog, catalog)) isUsed = true;
      return text;
   });
   return isUsed;
}

/** The advice to use CASCADE is left out: it would drop the tables too */
export function withoutCascadeHint (err: unknown): Error {
   return new Error(errorMessage(err).replace(/\s*Use DROP\.\.\.CASCADE to drop all dependents\.?/, ''));
}

/**
 * SUMMARIZE of a query. Its dates (`isDate`, by column) are read as timestamps: the average of the DATE columns goes
 * through nanoseconds, and a single date before 1677 or after 2262 ('9999-12-31') makes the whole summary fail
 */
export function summaryQuery (query: string, isDate: boolean[]): string {
   if (!isDate.some(Boolean)) return `SUMMARIZE\n${query}`;
   const names = isDate.map((_, i) => `c${i}`);
   const columns = names.map((name, i) => isDate[i] ? `CAST(${name} AS TIMESTAMP) AS ${name}` : name);
   return `SUMMARIZE\nSELECT ${columns.join(', ')} FROM (\n${query.trim().replace(/;\s*$/, '')}\n) AS q(${names.join(', ')})`;
}
