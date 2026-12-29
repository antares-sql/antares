import { ServerVariablesResult } from 'common/interfaces/antares';
import { scanSql } from 'common/libs/sqlScanner';

import { ErrorHints, errorMessage, lastNamePart } from '../../core/errorLocation';
import { variablesResult, variableText } from '../../core/serverVariables';

/**
 * Pure parsers of SQL Server metadata.
 */

/**
 * Body of a module definition read from sys.sql_modules (CREATE VIEW/PROCEDURE/FUNCTION/TRIGGER ... AS body):
 * the text after the first AS keyword outside strings, comments, quoted identifiers and parentheses
 * (parameter defaults can contain AS, e.g. CAST(x AS int)). For functions the AS follows RETURNS ...:
 * `RETURNS TABLE AS RETURN ...`, `RETURNS int AS BEGIN ... END`.
 * Returns the whole definition if no AS is found. Line ends are LF, like in the editor.
 */
export function moduleBody (definition: string): string {
   if (!definition) return '';
   definition = definition.replace(/\r\n?/g, '\n');

   let depth = 0;
   let previous = '';
   for (const segment of scanSql(definition, 'mssql')) {
      if (segment.type !== 'code') {
         if (segment.type !== 'comment') previous = '';
         continue;
      }
      const code = definition.slice(segment.start, segment.end);
      const token = /\(|\)|\b[A-Za-z_][\w@#$]*\b/g;
      let match: RegExpExecArray;

      while ((match = token.exec(code))) {
         const word = match[0].toUpperCase();
         if (word === '(') depth++;
         else if (word === ')') depth--;
         // WITH EXECUTE AS CALLER|OWNER|SELF|'user' is an option, not the start of the body
         else if (depth === 0 && word === 'AS' && previous !== 'EXECUTE')
            return definition.slice(segment.start + match.index + 2).replace(/^\s+/, '').trimEnd();
         previous = word;
      }
   }

   return definition.trim();
}

/**
 * The definition of a module (CREATE VIEW/PROCEDURE/FUNCTION/TRIGGER) in another schema: changes the names of its
 * header, the one of the module and the one of the table of a trigger. The body stays as it is.
 * `schema` is quoted, like the `names` to write in place of the ones of the text: a module that was renamed has still the old one.
 */
export function moveModule (definition: string, schema: string, names: { name?: string; table?: string } = {}): string {
   const tokens: { text: string; start: number; end: number }[] = [];
   for (const { type, start, end } of scanSql(definition, 'mssql')) {
      if (type === 'comment') continue;
      if (type !== 'code') {
         tokens.push({ text: definition.slice(start, end), start, end });
         continue;
      }
      for (const match of definition.slice(start, end).matchAll(/[\p{L}_#@][\p{L}\p{N}_@#$]*|[^\s]/gu))
         tokens.push({ text: match[0], start: start + match.index, end: start + match.index + match[0].length });
   }

   const word = (i: number) => tokens[i]?.text.toUpperCase();
   /** Index after a name with one or more parts */
   const nameEnd = (i: number) => {
      while (word(i + 1) === '.') i += 2;
      return i + 1;
   };

   const kind = tokens.findIndex((_, i) => /^(VIEW|PROC|PROCEDURE|FUNCTION|TRIGGER)$/.test(word(i)));
   if (kind === -1) return definition;

   const places = [{ first: kind + 1, name: names.name }];
   const next = nameEnd(kind + 1);
   if (word(kind) === 'TRIGGER' && word(next) === 'ON') places.push({ first: next + 1, name: names.table });

   // From the last one, to keep the positions of the others
   return places.reverse().reduce((sql, { first, name }) => {
      const last = tokens[nameEnd(first) - 1];
      return last ? `${sql.slice(0, tokens[first].start)}${schema}.${name ?? last.text}${sql.slice(last.end)}` : sql;
   }, definition);
}

/** Names with a schema in the predicate of a security policy, as the server writes it: ([schema].[function]([column],(1))) */
export function predicateObjects (definition: string): { schema: string; name: string; start: number; end: number }[] {
   const quoted = scanSql(definition, 'mssql').filter(({ type }) => type === 'identifier');
   const nameOf = ({ start, end }: { start: number; end: number }) => definition.slice(start + 1, end - 1).replaceAll(']]', ']');
   return quoted.flatMap((schema, i) => {
      const object = quoted[i + 1];
      const isPair = object && definition.slice(schema.end, object.start) === '.' && definition[schema.start - 1] !== '.';
      return isPair ? [{ schema: nameOf(schema), name: nameOf(object), start: schema.start, end: schema.end }] : [];
   });
}

/** The predicate with the functions of the schema `from` in `to` (quoted) */
export function movePredicate (definition: string, from: string, to: string): string {
   return predicateObjects(definition)
      .filter(({ schema }) => schema.toLowerCase() === from.toLowerCase())
      .reverse()
      .reduce((sql, { start, end }) => `${sql.slice(0, start)}${to}${sql.slice(end)}`, definition);
}

/** Default constraint definitions are stored wrapped in parentheses: ((0)), (getdate()), (N'x') */
export function unwrapDefault (definition: string | null): string | null {
   if (definition == null) return null;

   let value = definition.trim();
   while (value.startsWith('(') && value.endsWith(')') && isWrapped(value))
      value = value.slice(1, -1).trim();
   return value;
}

/** True if the first parenthesis closes at the end (not "(1) + (2)") */
function isWrapped (value: string): boolean {
   let depth = 0;
   for (const segment of scanSql(value, 'mssql')) {
      if (segment.type !== 'code') continue;
      for (let i = segment.start; i < segment.end; i++) {
         if (value[i] === '(') depth++;
         else if (value[i] === ')') {
            depth--;
            if (depth === 0 && i < value.length - 1) return false;
         }
      }
   }
   return depth === 0;
}

/** Referential action of sys.foreign_keys (NO_ACTION, SET_NULL...) as written in SQL */
export function referentialAction (desc: string): string {
   return (desc || 'NO_ACTION').replaceAll('_', ' ');
}

/** Parses @@VERSION: "Microsoft SQL Server 2022 (RTM-CU28) (KB...) - 16.0.4325.4 (X64) \n\tNov ... \n\tDeveloper Edition (64-bit) on Linux (...)" */
export function parseVersion (version: string) {
   const lines = (version || '').split('\n').map(line => line.trim()).filter(Boolean);
   const head = lines[0] || '';
   const name = head.split(' - ')[0].replace(/\s*\(.*$/, '').trim();
   const number = /-\s*([\d.]+)/.exec(head)?.[1] ?? '';
   const arch = /\((X64|X86|ARM64)\)/i.exec(head)?.[1] ?? '';
   const os = lines[lines.length - 1]?.split(' on ')[1] ?? '';

   return { name, number, arch, os };
}

/**
 * What follows RETURNS in a function definition, outside the parameter list:
 * `@t TABLE (id INT) AS BEGIN ... END` for multi-statement table-valued functions.
 */
export function returnsClause (definition: string): string {
   if (!definition) return '';
   definition = definition.replace(/\r\n?/g, '\n');

   let depth = 0;
   for (const segment of scanSql(definition, 'mssql')) {
      if (segment.type !== 'code') continue;
      const code = definition.slice(segment.start, segment.end);
      const token = /\(|\)|\b[A-Za-z_][\w@#$]*\b/g;
      let match: RegExpExecArray;

      while ((match = token.exec(code))) {
         if (match[0] === '(') depth++;
         else if (match[0] === ')') depth--;
         else if (depth === 0 && match[0].toUpperCase() === 'RETURNS')
            return definition.slice(segment.start + match.index + 7).replace(/^\s+/, '').trimEnd();
      }
   }

   return '';
}

/** Length of a parameter or return type as written in SQL: 50, MAX, 10,2 (empty for types without one) */
export function typeLength (type: string, maxLength: number, precision: number, scale: number): string {
   const name = type.toLowerCase();
   if (['varchar', 'char', 'varbinary', 'binary', 'nvarchar', 'nchar'].includes(name)) {
      if (maxLength === -1) return 'MAX';
      return String(['nvarchar', 'nchar'].includes(name) ? maxLength / 2 : maxLength);
   }
   if (['decimal', 'numeric'].includes(name)) return `${precision},${scale}`;
   if (['time', 'datetime2', 'datetimeoffset'].includes(name)) return String(scale);
   return '';
}

export interface ConfigurationRow {
   name: string;
   value: unknown;
   minimum: unknown;
   maximum: unknown;
   description: string | null;
   // eslint-disable-next-line camelcase
   is_dynamic: boolean;
}

/** Rows of sys.configurations (value = value_in_use) */
export function mapSqlServerConfigurations (rows: ConfigurationRow[]): ServerVariablesResult {
   return variablesResult(
      ['name', 'value', 'min', 'max', 'dynamic', 'description'],
      rows.map(row => ({
         name: row.name,
         value: variableText(row.value) ?? '',
         min: variableText(row.minimum),
         max: variableText(row.maximum),
         dynamic: !!row.is_dynamic,
         description: variableText(row.description)
      }))
   );
}

/**
 * Where a batch failed: SQL Server gives the line (not the one of a called procedure), and the message often
 * quotes the name or the token it is about
 */
export function sqlServerErrorHints (err: unknown): ErrorHints | null {
   const { lineNumber, procName } = (err ?? {}) as { lineNumber?: number; procName?: string };
   if (!lineNumber || procName) return null;

   const quoted = /(?:near|name) '([^']+)'/.exec(errorMessage(err));
   return quoted ? { line: lineNumber, token: lastNamePart(quoted[1]) } : { line: lineNumber };
}
