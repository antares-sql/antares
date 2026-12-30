import { ServerVariablesResult } from 'common/interfaces/antares';

import { ErrorHints } from '../../core/errorLocation';
import { variablesResult, variableText } from '../../core/serverVariables';

/**
 * Pure parsers of PostgreSQL metadata.
 */

export interface FunctionDefinition {
   /** Dollar-quoted body, quotes included ($function$ ... $function$) */
   sql: string;
   security: 'DEFINER' | 'INVOKER';
   language: string;
   /** Return type (functions only; SETOF removed) */
   returns?: string;
}

/**
 * Parses pg_get_functiondef() output. Header clauses (LANGUAGE, SECURITY, RETURNS) are read
 * from the part before the body, so text inside the body can't be mistaken for them.
 */
export function parseFunctionDefinition (definition: string): FunctionDefinition {
   const body = definition.match(/(\$(.*)\$)(.*)(\$(.*)\$)/gs)?.[0] ?? '';
   const header = body ? definition.slice(0, definition.indexOf(body)) : definition;
   const returns = header.match(/(?<=RETURNS )(.*)(?<=[\S+\n\r\s])/m)?.[0];

   return {
      sql: body,
      security: /SECURITY DEFINER/.test(header) ? 'DEFINER' : 'INVOKER',
      language: header.match(/(?<=LANGUAGE )(.*)(?<=[\S+\n\r\s])/m)?.[0],
      ...(returns !== undefined ? { returns: returns.replace('SETOF ', '').toUpperCase() } : {})
   };
}

/**
 * pg_get_functiondef() without the schema of the function, that it always writes. Only in the header: the body stays
 * as it is. `schema` is as written by quote_ident().
 */
export function unqualifiedRoutine (definition: string, schema: string): string {
   const [create] = /^CREATE OR REPLACE (?:FUNCTION|PROCEDURE) /.exec(definition) ?? [];
   return create && definition.startsWith(`${schema}.`, create.length)
      ? create + definition.slice(create.length + schema.length + 1)
      : definition;
}

export interface PgSettingRow {
   name: string;
   setting: string;
   unit: string | null;
   category: string | null;
   // eslint-disable-next-line camelcase
   short_desc: string | null;
   source: string | null;
   // eslint-disable-next-line camelcase
   boot_val: string | null;
   context: string;
}

/** Rows of pg_settings: settings with context 'postmaster' need a server restart */
export function mapPgSettings (rows: PgSettingRow[]): ServerVariablesResult {
   return variablesResult(
      ['name', 'value', 'unit', 'defaultValue', 'category', 'source', 'restartRequired', 'description'],
      rows.map(row => ({
         name: row.name,
         value: variableText(row.setting) ?? '',
         unit: variableText(row.unit),
         defaultValue: variableText(row.boot_val),
         category: variableText(row.category),
         source: variableText(row.source),
         restartRequired: row.context === 'postmaster',
         description: variableText(row.short_desc)
      }))
   );
}

/** Where a statement failed: PostgreSQL gives the position of the error, from 1 */
export function pgErrorHints (err: unknown): ErrorHints | null {
   const position = Number((err as { position?: string })?.position);
   return position > 0 ? { offset: position - 1 } : null;
}

/**
 * A value read by the driver with its NaN and infinities as text, also in arrays, points and circles: in the JSON of the
 * window and of the exports they would be null. Every other part of the app gets them already so
 */
export function nonFiniteAsText (value: unknown): unknown {
   if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
   if (Array.isArray(value)) return value.map(nonFiniteAsText);
   if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, nonFiniteAsText(item)]));
   return value;
}

/** A `real` with the fewest digits that give the same value: servers before PostgreSQL 12 send all of them (0.1 is 0.100000001) */
export function parseReal (text: string): number {
   const value = parseFloat(text);
   if (!Number.isFinite(value) || text.replace(/e.*$/i, '').replace(/\D/g, '').length < 9) return value;

   for (const digits of [6, 7, 8]) {
      const shorter = Number(value.toPrecision(digits));
      if (Math.fround(shorter) === Math.fround(value)) return shorter;
   }
   return value;
}
