import { ServerVariablesResult } from 'common/interfaces/antares';

import { ErrorHints, errorMessage, lastNamePart } from '../../core/errorLocation';
import { variablesResult, variableText } from '../../core/serverVariables';

/**
 * Pure parsers of SQLite metadata (CREATE statements stored in sqlite_master).
 */

/** An identifier in any SQLite quoting style: "x", `x`, [x] or bare */
const IDENT = '(?:"(?:[^"]|"")+"|`(?:[^`]|``)+`|\\[[^\\]]+\\]|[^\\s.(]+)';

const unquote = (identifier: string) => {
   const quote = identifier[0];
   if (quote === '"' || quote === '`')
      return identifier.slice(1, -1).replaceAll(quote + quote, quote);
   if (quote === '[')
      return identifier.slice(1, -1);
   return identifier;
};

export interface TriggerDefinition {
   sql: string;
   name: string;
   table: string;
   activation: string;
   event: string;
}

const TRIGGER_HEADER = new RegExp(
   `^\\s*CREATE\\s+(?:TEMP(?:ORARY)?\\s+)?TRIGGER\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:${IDENT}\\.)?${IDENT}\\s+` +
   '(?:(BEFORE|AFTER|INSTEAD\\s+OF)\\s+)?(DELETE|INSERT|UPDATE)(?:\\s+OF\\s+[^]*?)?\\s+ON\\s+' +
   `(${IDENT})`,
   'i'
);

/** Parses a CREATE TRIGGER statement. `sql` is the BEGIN ... END block */
export function parseTrigger (statement: string, name: string): TriggerDefinition {
   const header = statement.match(TRIGGER_HEADER);
   if (!header)
      throw new Error(`Unable to parse trigger definition: ${statement}`);

   const afterHeader = statement.slice(header.index + header[0].length);
   const begin = afterHeader.search(/\bBEGIN\b/i);

   return {
      sql: begin >= 0 ? afterHeader.slice(begin).trim() : afterHeader.trim(),
      name,
      table: unquote(header[3]),
      activation: (header[1] ?? 'BEFORE').toUpperCase().replace(/\s+/, ' '),
      event: header[2].toUpperCase()
   };
}

/**
 * The AUTOINCREMENT column of a table, from its CREATE TABLE statement and pragma_table_info rows.
 * SQLite allows AUTOINCREMENT only on a single INTEGER PRIMARY KEY, so it is that column if the keyword is present.
 */
export function findAutoIncrementColumn (statement: string, columns: { name: string; type: string; pk: number }[]): string | null {
   // Ignore the keyword inside string literals and comments
   const code = (statement ?? '').replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, '');
   if (!/\bAUTOINCREMENT\b/i.test(code)) return null;

   return integerPrimaryKey(columns);
}

const integerPrimaryKey = (columns: { name: string; type: string; pk: number }[]) => {
   const primary = columns.filter(column => Number(column.pk) > 0);
   return primary.length === 1 && primary[0].type.toUpperCase() === 'INTEGER' ? primary[0].name : null;
};

/** The INTEGER PRIMARY KEY of a table: an alias of the rowid, numbered when left out also without AUTOINCREMENT */
export function findRowidColumn (statement: string, columns: { name: string; type: string; pk: number }[]): string | null {
   const isWithoutRowid = /\bWITHOUT\s+ROWID\b[^)]*$/i.test(statement ?? '');
   return statement && !isWithoutRowid ? integerPrimaryKey(columns) : null;
}

/**
 * The predicate (without WHERE) of a partial index, from its CREATE INDEX statement; null if it has none.
 * The WHERE follows the column list: the first parenthesis outside quotes and comments.
 */
export function parseIndexWhere (statement: string): string | null {
   const sql = statement ?? '';
   const skipped = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\//y; // Quotes and comments
   let depth = 0;
   let i = 0;

   while (i < sql.length) {
      skipped.lastIndex = i;
      const skip = skipped.exec(sql);

      if (skip)
         i += skip[0].length;
      else {
         if (sql[i] === '(')
            depth++;
         else if (sql[i] === ')' && --depth === 0) {
            const where = sql.slice(i + 1).match(/^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*WHERE\s+([\s\S]*?)[\s;]*$/i);
            return where ? where[1] : null;
         }
         i++;
      }
   }

   return null;
}

/** Quoted text and comments, replaced by spaces of the same length: what remains is SQL structure */
const maskQuotes = (sql: string) =>
   sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\//g, match => ' '.repeat(match.length));

/** Index of the parenthesis closing the one at `open` (in masked SQL) */
const closingParen = (masked: string, open: number) => {
   let depth = 0;
   for (let i = open; i < masked.length; i++) {
      if (masked[i] === '(') depth++;
      else if (masked[i] === ')' && --depth === 0) return i;
   }
   return masked.length;
};

const unquoteIdentifier = (name: string) => {
   const quote = name[0];
   if (quote === '"' || quote === '`') return name.slice(1, -1).replaceAll(quote + quote, quote);
   if (quote === '[') return name.slice(1, -1);
   return name;
};

/** Expressions of the generated columns of a CREATE TABLE statement, by column name */
export function parseGeneratedColumns (statement: string): Record<string, string> {
   const sql = statement ?? '';
   const masked = maskQuotes(sql);
   const open = masked.indexOf('(');
   const generated: Record<string, string> = {};
   if (open === -1) return generated;
   const close = closingParen(masked, open);

   // Column definitions and table constraints: split on the commas outside parentheses
   let start = open + 1;
   let depth = 0;
   for (let i = open + 1; i <= close; i++) {
      if (masked[i] === '(') depth++;
      else if (masked[i] === ')' && i !== close) depth--;
      else if ((masked[i] === ',' && depth === 0) || i === close) {
         const item = sql.slice(start, i);
         const itemMasked = masked.slice(start, i);
         // AS ( outside the parentheses of the definition (not CAST(x AS ...))
         const as = /\bAS\s*\(/ig;
         let match;
         while ((match = as.exec(itemMasked))) {
            const before = itemMasked.slice(0, match.index);
            if ((before.match(/\(/g) || []).length !== (before.match(/\)/g) || []).length) continue;
            const exprOpen = match.index + match[0].length - 1;
            // Name: where the definition starts, after comments
            const name = item.replace(/^(?:\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)*/, '').match(/^("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|[^\s(]+)/)[0];
            generated[unquoteIdentifier(name)] = item.slice(exprOpen + 1, closingParen(itemMasked, exprOpen)).trim();
            break;
         }
         start = i + 1;
      }
   }

   return generated;
}

const VIEW_HEADER = new RegExp(
   `^\\s*CREATE\\s+(?:TEMP(?:ORARY)?\\s+)?VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:${IDENT}\\.)?${IDENT}\\s*(?:\\([^)]*\\)\\s*)?AS\\s`,
   'i'
);

/** The SELECT of a CREATE VIEW statement */
export function parseViewSelect (statement: string): string {
   const header = statement.match(VIEW_HEADER);
   return header ? statement.slice(header[0].length) : statement.match(/(?<=(AS|as)( |\n)).*?$/gs)?.[0];
}

/**
 * Converts the BigInt values of a row read with safeIntegers(true): numbers within the safe range
 * become Number, larger ones become strings (as the pg driver does for int8), so they keep their
 * exact value in the UI and in the WHERE clauses built from them.
 */
export const normalizeIntegers = <T extends Record<string, unknown>>(row: T): T => {
   for (const key in row) {
      const value = row[key];
      if (typeof value === 'bigint') {
         (row as Record<string, unknown>)[key] = value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER
            ? Number(value)
            : value.toString();
      }
   }
   return row;
};

/** Declared type of a result column split in name and length: "VARCHAR(50)" → ["VARCHAR", 50] */
export const parseDeclaredType = (type: string): [string, number?] => type?.includes('(')
   ? type.replace(')', '').split('(').map((el: string | number) => !isNaN(Number(el)) ? Number(el) : (el as string).trim()) as [string, number?]
   : [type, null];

/** PRAGMAs shown by the Variables tool, read one by one (PRAGMA main.<name>) */
export const VARIABLE_PRAGMAS = [
   'journal_mode', 'foreign_keys', 'synchronous', 'page_size', 'page_count', 'cache_size', 'encoding', 'auto_vacuum',
   'user_version', 'application_id', 'busy_timeout', 'temp_store', 'locking_mode', 'recursive_triggers',
   'secure_delete', 'wal_autocheckpoint', 'mmap_size'
];

/** Values of the PRAGMAs by name: the ones that could not be read (undefined) are left out */
export function mapSQLitePragmas (values: Record<string, unknown>): ServerVariablesResult {
   return variablesResult(
      ['name', 'value'],
      Object.entries(values)
         .filter(([, value]) => value !== undefined)
         .map(([name, value]) => ({ name, value: variableText(value) ?? '' }))
   );
}

/** Where a statement failed: SQLite tells only the token of syntax errors or the name of a missing object */
export function sqliteErrorHints (err: unknown): ErrorHints | null {
   const message = errorMessage(err);
   const syntax = /near "([^"]+)": syntax error/.exec(message);
   if (syntax) return { token: syntax[1] };

   const missing = /no such (?:column|table|function): (\S+)/.exec(message);
   return missing ? { token: lastNamePart(missing[1]) } : null;
}
