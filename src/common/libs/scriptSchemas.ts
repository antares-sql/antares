import { ClientCode } from 'common/interfaces/antares';
import { ScriptSchemas } from 'common/interfaces/importer';

import { blockCommentEnd, scanSql, splitStatements } from './sqlScanner';

/*
 * Schemas an SQL script names: with them the import window shows where the file goes, and the importer keeps it in the
 * schema the user chose. Built on the scanner of the editor: strings, comments and routine bodies are not SQL to read.
 * Only the objects a statement creates or changes count, not the ones it reads or references.
 */

/** What a statement does with schemas, null if nothing */
export type SchemaUse =
   /** It only sets, creates or changes a schema: left out, the script goes on in the current one. No names: a reset */
   | { type: 'switch'; schemas: string[] }
   /** It changes objects: `schemas` of the ones with a qualified name, `unqualified` if some have none */
   | { type: 'write'; schemas: string[]; unqualified: boolean; databases: string[] };

/** The names are at the start of a statement: the rows of an INSERT can take megabytes */
const HEAD_SIZE = 4096;

const isMySQL = (client: ClientCode) => client === 'mysql' || client === 'maria';
const ignoresCase = (client: ClientCode) => client === 'mssql' || client === 'duckdb';

export const isSameSchema = (a: string, b: string, client: ClientCode) => ignoresCase(client) ? a.toLowerCase() === b.toLowerCase() : a === b;

/** Always there, not a destination */
const SYSTEM_SCHEMAS = ['pg_catalog', 'pg_temp', '$user'];

const IDENT = '(?:"(?:[^"]|"")*"|`(?:[^`]|``)*`|\\[(?:[^\\]]|\\]\\])*\\]|[\\w$\\u0080-\\uffff]+)';
const NAME = new RegExp(`^\\s*(${IDENT}(?:\\s*\\.\\s*${IDENT})*)(\\s*\\.\\s*\\*)?`);

function unquote (part: string, client: ClientCode) {
   const quote = part[0];
   if (quote === '"' || quote === '`') return part.slice(1, -1).split(quote + quote).join(quote);
   if (quote === '[') return part.slice(1, -1).replace(/\]\]/g, ']');
   return client === 'pg' ? part.toLowerCase() : part;
}

const splitName = (name: string, client: ClientCode) => name.match(new RegExp(IDENT, 'g')).map(part => unquote(part, client));

/** Start of the code: the comments before it can be longer than the head */
function afterComments (sql: string, client: ClientCode) {
   const isCode = /\S/g;
   let position = 0;
   for (;;) {
      isCode.lastIndex = position;
      const start = isCode.exec(sql)?.index ?? sql.length;
      const isLine = sql.startsWith('--', start) || (isMySQL(client) && sql[start] === '#');
      const isBlock = sql.startsWith('/*', start) && !(isMySQL(client) && /^\/\*(?:M?!|\+)/.test(sql.slice(start, start + 4)));
      if (!isLine && !isBlock) return start;

      if (isBlock) {
         position = blockCommentEnd(sql, start, client);
         continue;
      }
      const newline = sql.indexOf('\n', start);
      if (newline === -1) return sql.length;
      position = newline + 1;
   }
}

/** The start of a statement, with the comments executed by MySQL and MariaDB as the code they are */
function headOf (sql: string, client: ClientCode) {
   const start = afterComments(sql, client);
   const head = sql.slice(start, start + HEAD_SIZE);
   if (!isMySQL(client)) return head;

   return scanSql(head, client).map(({ type, start, end }) => {
      const text = head.slice(start, end);
      const executed = (type === 'hint' || type === 'comment') && /^\/\*M?!\d*([\s\S]*?)(?:\*\/)?$/.exec(text);
      return executed ? ` ${executed[1]} ` : text;
   }).join('');
}

/** The statement without comments and strings (`names`), and also without quoted identifiers (`code`), with the same positions */
function mask (sql: string, client: ClientCode) {
   let names = '';
   let code = '';
   for (const { type, start, end } of scanSql(sql, client)) {
      const text = sql.slice(start, end);
      const isCode = type === 'code' || type === 'hint';
      names += isCode || type === 'identifier' ? text : ' '.repeat(text.length);
      code += isCode ? text : (type === 'identifier' ? 'x' : ' ').repeat(text.length);
   }
   return { names, code };
}

/** Names of a search_path; undefined when it's not a list of names */
function searchPath (value: string, client: ClientCode) {
   const names = value.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
      .map(name => name.trim().replace(/^E?'([\s\S]*)'$/i, '$1'))
      .filter(Boolean)
      .map(name => unquote(name, client));
   return names.filter(name => !SYSTEM_SCHEMAS.includes(name));
}

/** Objects are created in the first schema of the path: the others are only read */
const switchTo = (path: string[]): SchemaUse => ({ type: 'switch', schemas: path.slice(0, 1) });

const SCHEMA_STATEMENT = /^\s*(?:CREATE|DROP|ALTER)\s+(?:OR\s+REPLACE\s+)?(DATABASE|SCHEMA)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:AUTHORIZATION\s+)?/i;
const COMMENT_ON_SCHEMA = /^\s*COMMENT\s+ON\s+SCHEMA\s+/i;
const USE = /^\s*USE\s+/i;
const SET_PATH = /^\s*SET\s+(?:(?:SESSION|LOCAL|GLOBAL)\s+)?(?:search_path\s*(?:=|\bTO\b)|schema\s*=?)\s*([^;]*)/i;
const RESET_PATH = /^\s*(?:RESET\s+(?:ALL|search_path|schema)|DISCARD\s+ALL)\b/i;
const SET_CONFIG = /\bset_config\s*\(\s*E?'search_path'\s*,\s*/i;
const LITERAL = /^E?'((?:[^']|'')*)'\s*,/i;

function switchOf (sql: string, names: string, client: ClientCode): SchemaUse | null {
   const nameFrom = (pattern: RegExp) => {
      const start = pattern.exec(names);
      const name = start && NAME.exec(names.slice(start[0].length));
      return name ? splitName(name[1], client) : null;
   };

   const schemaStatement = SCHEMA_STATEMENT.exec(names);
   if (schemaStatement) {
      // CREATE DATABASE is another thing where a database contains schemas
      if (/DATABASE/i.test(schemaStatement[1]) && !isMySQL(client)) return null;
      const name = nameFrom(SCHEMA_STATEMENT)?.pop();
      if (!name) return null;
      // PostgreSQL can create the objects of the schema in the same statement
      const withObjects = /\b(?:CREATE|GRANT)\b/i.test(names.slice(schemaStatement[0].length));
      return withObjects || client === 'mssql'
         ? { type: 'write', schemas: [name], unqualified: false, databases: [] }
         : { type: 'switch', schemas: [name] };
   }
   if (client === 'pg' && COMMENT_ON_SCHEMA.test(names))
      return { type: 'switch', schemas: nameFrom(COMMENT_ON_SCHEMA) ?? [] };

   if (USE.test(names) && client !== 'pg') {
      const name = nameFrom(USE);
      if (!name) return null;
      return client === 'mssql'
         ? { type: 'write', schemas: [], unqualified: false, databases: name }
         : { type: 'switch', schemas: name.slice(-1) };
   }

   if (client !== 'pg' && client !== 'duckdb') return null;
   if (RESET_PATH.test(names)) return switchTo([]);

   const isSet = SET_PATH.exec(names);
   if (isSet) {
      const value = SET_PATH.exec(sql)?.[1].trim() ?? '';
      return switchTo(/^DEFAULT$/i.test(value) ? [] : searchPath(client === 'duckdb' ? value.replace(/^'([\s\S]*)'$/, '$1') : value, client));
   }

   const config = SET_CONFIG.exec(sql);
   if (config && /\bset_config\s*\(/i.test(names)) {
      const value = sql.slice(config.index + config[0].length);
      const literal = LITERAL.exec(value);
      if (literal) return switchTo(searchPath(literal[1].replace(/''/g, '\''), client));
      // Relative to the current schema (dumps of Antares, for the types of extensions): it doesn't leave it
      return /\bcurrent_schema\b/i.test(value) ? null : switchTo([]);
   }
   return null;
}

const OBJECT_TYPES = ['TABLE', 'VIEW', 'INDEX', 'SEQUENCE', 'FUNCTION', 'PROCEDURE', 'ROUTINE', 'TRIGGER', 'TYPE', 'DOMAIN', 'EVENT', 'AGGREGATE', 'MACRO', 'SYNONYM', 'COLLATION', 'POLICY', 'STATISTICS'];
const OBJECT = new RegExp(`\\b(${OBJECT_TYPES.join('|')})\\b(?!\\s+FUNCTION\\b)\\s*(?:CONCURRENTLY\\s+)?(?:IF\\s+(?:NOT\\s+)?EXISTS\\s+)?(?:ONLY\\s+)?`, 'i');
/** The object belongs to a table named after ON: PostgreSQL writes no schema in the name of the index or trigger */
const ON_TABLE = /\bON\s+(?:ONLY\s+)?/i;

/** Up to the name of the changed object */
const TARGETS: RegExp[] = [
   /^\s*INSERT\s+(?:(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY|IGNORE|OVERWRITE)\s+)*(?:OR\s+\w+\s+)?(?:INTO\s+)?(?:TABLE\s+)?/i,
   /^\s*REPLACE\s+(?:(?:LOW_PRIORITY|DELAYED)\s+)?(?:INTO\s+)?/i,
   /^\s*UPDATE\s+(?:(?:LOW_PRIORITY|IGNORE|ONLY)\s+)*/i,
   /^\s*DELETE\s+(?:(?:LOW_PRIORITY|QUICK|IGNORE)\s+)*(?:FROM\s+)?(?:ONLY\s+)?/i,
   /^\s*MERGE\s+(?:INTO\s+)?/i,
   /^\s*TRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?/i,
   /^\s*COPY\s+/i,
   /^\s*LOCK\s+TABLES?\s+/i,
   /^\s*RENAME\s+TABLES?\s+/i,
   /^\s*LOAD\s+DATA\b[\s\S]*?\bINTO\s+TABLE\s+/i,
   /^\s*REFRESH\s+MATERIALIZED\s+VIEW\s+(?:CONCURRENTLY\s+)?/i
];

function writeOf (sql: string, names: string, code: string, client: ClientCode): SchemaUse | null {
   const use = { type: 'write' as const, schemas: [] as string[], unqualified: false, databases: [] as string[] };

   const add = (parts: string[]) => {
      if (parts.length === 1) use.unqualified = true;
      else {
         const schema = parts[parts.length - 2];
         if (!SYSTEM_SCHEMAS.includes(schema)) use.schemas.push(schema);
         if (parts.length > 2 && ignoresCase(client)) use.databases.push(parts[parts.length - 3]);
      }
   };
   /** Adds the name at `start`, and the ones after it in a list; false when there is none */
   const addAt = (start: number, { list = false, column = false } = {}) => {
      const match = NAME.exec(names.slice(start));
      if (!match) return false;
      const parts = splitName(match[1], client);
      if (match[2]) parts.push('*'); // GRANT ... ON schema.*
      if (column && parts.length > 1) parts.pop();
      add(parts);
      const next = list && /^\s*,\s*/.exec(names.slice(start + match[0].length));
      if (next) addAt(start + match[0].length + next[0].length, { list });
      return true;
   };
   const result = () => use.schemas.length || use.unqualified ? use : null;

   if (/^\s*(?:CREATE|ALTER|DROP)\b/i.test(code)) {
      const object = OBJECT.exec(code);
      if (!object) return null;
      const type = object[1].toUpperCase();
      const isOnTable = ['INDEX', 'TRIGGER', 'POLICY'].includes(type);
      const start = object.index + object[0].length;
      const on = isOnTable && ON_TABLE.exec(code.slice(start));
      if (on) {
         addAt(start + on.index + on[0].length);
         // The name of the object has a schema only if written
         use.unqualified &&= !use.schemas.length;
         const name = NAME.exec(names.slice(start));
         if (name && splitName(name[1], client).length > 1) addAt(start);
      }
      else addAt(start, { list: /^\s*DROP\b/i.test(code) });
      return result();
   }

   if (/^\s*COMMENT\s+ON\b/i.test(code)) {
      const target = /^\s*COMMENT\s+ON\s+(?:MATERIALIZED\s+|FOREIGN\s+)?(\w+)\s+/i.exec(code);
      if (!target) return null;
      const type = target[1].toUpperCase();
      const on = ['CONSTRAINT', 'TRIGGER', 'POLICY', 'RULE'].includes(type) && /\bON\s+(?:DOMAIN\s+)?/i.exec(code.slice(target[0].length));
      if (on) addAt(target[0].length + on.index + on[0].length);
      else if (type === 'COLUMN' || OBJECT_TYPES.includes(type)) addAt(target[0].length, { column: type === 'COLUMN' });
      return result();
   }

   if (/^\s*(?:GRANT|REVOKE)\b/i.test(code)) {
      const inSchema = /\b(?:IN|ON)\s+SCHEMA\s+/i.exec(code);
      const on = inSchema ?? new RegExp(`\\bON\\s+(?:(?:${OBJECT_TYPES.join('|')})\\s+)?`, 'i').exec(code);
      const name = on && NAME.exec(names.slice(on.index + on[0].length));
      if (!name) return null;
      if (inSchema) use.schemas.push(...splitName(name[1], client));
      else addAt(on.index + on[0].length, { list: true });
      return result();
   }

   // The next value of a sequence, whose name is a string
   const setval = /^\s*SELECT\b/i.test(code) && /\bsetval\s*\(\s*E?'((?:[^']|'')*)'/i.exec(sql);
   if (setval) {
      const name = NAME.exec(setval[1].replace(/''/g, '\''));
      if (name) add(splitName(name[1], client));
      return result();
   }

   for (const pattern of TARGETS) {
      const target = pattern.exec(code);
      if (!target) continue;
      addAt(target[0].length, { list: /^\s*TRUNCATE\b/i.test(code) });
      return result();
   }
   return null;
}

/** What a statement of a script does with schemas */
export function schemaUseOf (statement: string, client: ClientCode): SchemaUse | null {
   const sql = headOf(statement, client);
   const { names, code } = mask(sql, client);
   return switchOf(sql, names, client) ?? writeOf(sql, names, code, client);
}

const isSchemaCreation = (statement: string, client: ClientCode) => {
   const { names } = mask(headOf(statement, client), client);
   return /^\s*CREATE\b/i.test(names) && SCHEMA_STATEMENT.test(names);
};

/** An object named by a statement: `name` as written, `plainName` without schema and quotes */
export interface ScriptObject {
   type: string;
   name: string;
   plainName: string;
   /** CREATE MACRO ... AS TABLE */
   isTable?: boolean;
}

/** Up to the name of what a CREATE makes. Not the indexes, that are removed with their table */
const CREATED = /\b(SECURITY\s+POLICY|TABLE|VIEW|FUNCTION|PROCEDURE|PROC|TRIGGER|EVENT|SEQUENCE|TYPE|DOMAIN|EXCEPTION|MACRO|INDEX)\b\s*(?:IF\s+NOT\s+EXISTS\s+)?/i;

/** The object a CREATE statement makes, null for the other statements */
export function createdObject (statement: string, client: ClientCode): ScriptObject | null {
   const { names, code } = mask(headOf(statement, client), client);
   if (!/^\s*CREATE\b/i.test(code)) return null;
   const object = CREATED.exec(code);
   if (!object || object[1].toUpperCase() === 'INDEX') return null;
   const start = object.index + object[0].length;
   const name = NAME.exec(names.slice(start))?.[1];
   if (!name) return null;
   const type = object[1].toUpperCase();
   return {
      type: type === 'PROC' ? 'PROCEDURE' : type,
      name,
      plainName: splitName(name, client).pop(),
      ...(type === 'MACRO' && /\)\s*AS\s+TABLE\b/i.test(code) ? { isTable: true } : {})
   };
}

/** What a statement works on, to name it in an error */
export function statementObject (statement: string, client: ClientCode): string | null {
   const created = createdObject(statement, client);
   if (created) return created.name;
   const { names, code } = mask(headOf(statement, client), client);
   const start = /^\s*(?:INSERT\s+INTO|(?:ALTER|DROP)\s+TABLE(?:\s+IF\s+EXISTS)?(?:\s+ONLY)?|CREATE\s[^(]*?\b(?:INDEX|POLICY)\b[^(]*?\bON)\s+/i.exec(code);
   return start ? NAME.exec(names.slice(start[0].length))?.[1] ?? null : null;
}

const T_SQL_MODULE = /^\s*(?:CREATE|ALTER)\s+(?:OR\s+ALTER\s+)?(?:VIEW|PROC|PROCEDURE|FUNCTION|TRIGGER)\b/i;
/** Not the ones in the middle of a statement: ON DELETE CASCADE, WHEN MATCHED THEN UPDATE, GRANT INSERT ON */
const T_SQL_STATEMENT = /(?<!\b(?:ON|THEN|FOR|AFTER|BEFORE|GRANT|DENY|REVOKE)\s+)\b(?:CREATE|ALTER|DROP|INSERT|UPDATE(?!\s+(?:STATISTICS|SET)\b)|DELETE|TRUNCATE|MERGE|USE)\b/gi;

/** The statements of a T-SQL batch, that don't need a separator: a module is the only one of its batch */
function batchStatements (batch: string) {
   const { code } = mask(batch, 'mssql');
   if (T_SQL_MODULE.test(code)) return [batch];
   const starts = [...code.matchAll(T_SQL_STATEMENT)].map(match => match.index);
   return starts.map((start, i) => batch.slice(start, starts[i + 1]));
}

/** Rows of COPY ... FROM stdin, and psql commands: not SQL */
const COPY_DATA = /^(COPY\b(?:"[^"]*"|[^;"])*?\bFROM\s+STDIN\b[^;]*;)[^\n]*\n[\s\S]*?(?:^\\\.[ \t]*\r?$|$(?![\s\S]))/gim;
const PSQL_COMMAND = /^\\[a-z][^\n]*$/gim;

/**
 * Schemas named by a script, read from its start (`isWhole`: `text` is all of it). An aid, not a guarantee: others can
 * come later, the importer checks them again. `defaultSchema`: for engines without a current schema that can be
 * chosen (SQL Server), where the names without a schema go.
 */
export function analyzeScriptSchemas (text: string, client: ClientCode, { isWhole = true, defaultSchema }: { isWhole?: boolean; defaultSchema?: string } = {}): ScriptSchemas {
   let script = text.replace(/^\uFEFF/, '');
   if (client === 'pg') script = script.replace(COPY_DATA, '$1\n').replace(PSQL_COMMAND, '');

   const { statements, rest } = splitStatements(script, client, { final: isWhole });
   // The last statement is cut: its names can be read only if they were not
   if (rest.length > HEAD_SIZE) statements.push(rest);

   const switched: string[] = [];
   const written: string[] = [];
   const databases: string[] = [];
   const creates: string[] = [];
   let isSwitched = false;
   let unqualified = false;
   const add = (list: string[], names: string[]) => {
      for (const name of names)
         if (!list.some(item => isSameSchema(item, name, client))) list.push(name);
   };

   for (const statement of client === 'mssql' ? statements.flatMap(batchStatements) : statements) {
      const use = schemaUseOf(statement, client);
      if (!use) continue;
      if (isSchemaCreation(statement, client)) add(creates, use.schemas);
      if (use.type === 'switch') {
         isSwitched = true;
         add(switched, use.schemas);
         continue;
      }
      add(written, use.schemas);
      add(databases, use.databases);
      if (!use.unqualified) continue;
      if (defaultSchema) add(written, [defaultSchema]);
      else if (!isSwitched) unqualified = true;
   }

   const schemas: string[] = [];
   add(schemas, switched);
   add(schemas, written);
   if (defaultSchema && !schemas.length) schemas.push(defaultSchema);

   const choice = !schemas.length
      ? 'any'
      : defaultSchema || switched.length > 1 || (written.length && !unqualified)
         ? 'fixed'
         : written.length ? 'partial' : 'replaceable';
   return { schemas, choice, databases, ...(creates.length ? { creates } : {}) };
}

/** What to do with a statement of a script imported in the schema `target` */
export function guardStatement (statement: string, client: ClientCode, { target, skip = [], write = [] }: { target: string; skip?: string[]; write?: string[] }): 'run' | 'skip' | { schema: string } {
   const use = schemaUseOf(statement, client);
   if (!use) return 'run';
   const outside = use.schemas.filter(name => !isSameSchema(name, target, client));
   const isIn = (list: string[]) => (name: string) => list.some(item => isSameSchema(item, name, client));

   if (use.type === 'write') {
      const unexpected = outside.find(name => !isIn(write)(name));
      return unexpected === undefined ? 'run' : { schema: unexpected };
   }
   // A reset of the current schema would leave the chosen one
   if (!use.schemas.length) return 'skip';
   if (!outside.length) return 'run';
   const unexpected = outside.find(name => !isIn(skip)(name));
   return unexpected === undefined ? 'skip' : { schema: unexpected };
}
