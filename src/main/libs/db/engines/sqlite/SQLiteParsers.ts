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
            const rest = sql.slice(i + 1);
            const where = /^\s*WHERE\b/i.exec(maskQuotes(rest)); // Also WHERE(a > 1), without a space
            if (!where) return null;

            let end = rest.length;
            while (/[\s;]/.test(rest.charAt(end - 1))) end--;
            return rest.slice(where[0].length, end).trimStart();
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

/** Items of the list in the first parentheses of a statement (columns and constraints), with their quoted texts and comments masked */
function listItems (sql: string): { text: string; masked: string }[] {
   const masked = maskQuotes(sql);
   const open = masked.indexOf('(');
   if (open === -1) return [];
   const close = closingParen(masked, open);
   const items: { text: string; masked: string }[] = [];

   let start = open + 1;
   let depth = 0;
   for (let i = open + 1; i <= close; i++) {
      if (masked[i] === '(') depth++;
      else if (masked[i] === ')' && i !== close) depth--;
      else if ((masked[i] === ',' && depth === 0) || i === close) {
         items.push({ text: sql.slice(start, i), masked: masked.slice(start, i) });
         start = i + 1;
      }
   }
   return items;
}

/** Name of the column an item defines, after the comments */
const itemName = (text: string) => unquoteIdentifier(text.replace(/^(?:\s|--[^\n]*\n?|\/\*[\s\S]*?\*\/)*/, '').match(/^("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|[^\s(]*)/)[0]);

export interface TableDetails {
   /** By column, only the ones written */
   collations: Record<string, string>;
   /** `name` is empty if it was not given */
   checks: { name: string; clause: string }[];
   /** When each foreign key is checked, in the order they are written: empty if it's not told */
   deferrals: string[];
   /** What a constraint does with a row that breaks it (`ON CONFLICT ...`), by `conflictKey()`: only the ones written */
   conflicts: Record<string, string>;
}

/** Identifies a constraint by its columns */
export const conflictKey = (kind: 'NOT NULL' | 'PRIMARY' | 'UNIQUE', columns: string[]) => JSON.stringify([kind, ...columns.map(name => name.toLowerCase())]);

/** What of a CREATE TABLE statement the pragmas don't tell */
export function parseTableDefinition (statement: string | null): TableDetails {
   const details: TableDetails = { collations: {}, checks: [], deferrals: [], conflicts: {} };

   for (const { text, masked } of listItems(statement ?? '')) {
      // What is inside the parentheses of the item is not a clause of it
      let depth = 0;
      const outside = [...masked].map(char => {
         if (char === ')') depth--;
         const shown = depth ? ' ' : char;
         if (char === '(') depth++;
         return shown;
      }).join('');

      const collation = /\bCOLLATE\s*/i.exec(outside);
      if (collation) details.collations[itemName(text)] = itemName(text.slice(collation.index + 'COLLATE'.length));

      for (const check of outside.matchAll(/\bCHECK\s*\(/gi)) {
         const open = check.index + check[0].length - 1;
         const named = new RegExp(`\\bCONSTRAINT\\s+(${IDENT})\\s*$`, 'i').exec(text.slice(0, check.index));
         details.checks.push({ name: named ? unquoteIdentifier(named[1]) : '', clause: text.slice(open + 1, closingParen(masked, open)).trim() });
      }

      for (const reference of outside.split(/\bREFERENCES\b/i).slice(1))
         details.deferrals.push(/\b(?:NOT\s+)?DEFERRABLE\b(?:\s+INITIALLY\s+(?:DEFERRED|IMMEDIATE))?/i.exec(reference)?.[0].replace(/\s+/g, ' ').toUpperCase() ?? '');

      for (const { 0: found, 1: kind, 2: list, 3: action, index } of outside.matchAll(/\b(NOT\s+NULL|PRIMARY\s+KEY|UNIQUE)\b\s*(\(\s*\))?(?:\s*(?:ASC|DESC)\b)?\s*ON\s+CONFLICT\s+(\w+)/gi)) {
         const columns = list ? listItems(text.slice(index, index + found.length)).map(item => itemName(item.text)) : [itemName(text)];
         details.conflicts[conflictKey(/^NOT/i.test(kind) ? 'NOT NULL' : /^P/i.test(kind) ? 'PRIMARY' : 'UNIQUE', columns)] = `ON CONFLICT ${action.toUpperCase()}`;
      }
   }
   return details;
}

/** Columns and expressions of a CREATE INDEX statement, without their collation and order */
export const parseIndexParts = (statement: string): string[] =>
   listItems(statement ?? '').map(({ text }) => text.trim().replace(/\s+(?:ASC|DESC)$/i, '').replace(new RegExp(`\\s+COLLATE\\s+${IDENT}$`, 'i'), '').trim());

/** Expressions of the generated columns of a CREATE TABLE statement, by column name */
export function parseGeneratedColumns (statement: string): Record<string, string> {
   const generated: Record<string, string> = {};
   for (const { text, masked } of listItems(statement ?? '')) {
      // AS ( outside the parentheses of the definition (not CAST(x AS ...))
      for (const as of masked.matchAll(/\bAS\s*\(/ig)) {
         const before = masked.slice(0, as.index);
         if ((before.match(/\(/g) || []).length !== (before.match(/\)/g) || []).length) continue;
         const open = as.index + as[0].length - 1;
         generated[itemName(text)] = text.slice(open + 1, closingParen(masked, open)).trim();
         break;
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
 * Converts the numbers of a row read with safeIntegers(true): integers within the safe range
 * become Number, larger ones become strings (as the pg driver does for int8), so they keep their
 * exact value in the UI and in the WHERE clauses built from them. The infinities, that JSON doesn't have,
 * become the text SQLite reads back as the number: `Infinity` is a text there, that a column of numbers can have too.
 */
export const normalizeNumbers = <T extends Record<string, unknown>>(row: T): T => {
   for (const key in row) {
      const value: unknown = row[key];
      if (typeof value === 'bigint') {
         (row as Record<string, unknown>)[key] = value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER
            ? Number(value)
            : value.toString();
      }
      else if (value === Infinity || value === -Infinity)
         (row as Record<string, unknown>)[key] = value > 0 ? '9e999' : '-9e999';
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
