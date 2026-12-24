import { ServerVariablesResult } from 'common/interfaces/antares';

import { ErrorHints, errorMessage } from '../../core/errorLocation';
import { variablesResult, variableText } from '../../core/serverVariables';

/**
 * Pure parsers of Firebird metadata.
 */

export interface ConfigRow {
   RDB$CONFIG_NAME: string;
   RDB$CONFIG_VALUE: string | null;
   RDB$CONFIG_DEFAULT: string | null;
   RDB$CONFIG_SOURCE: string | null;
}

/** Rows of RDB$CONFIG (Firebird 4+) */
export function mapFirebirdConfig (rows: ConfigRow[]): ServerVariablesResult {
   return variablesResult(
      ['name', 'value', 'defaultValue', 'source'],
      rows.map(row => ({
         name: variableText(row.RDB$CONFIG_NAME),
         value: variableText(row.RDB$CONFIG_VALUE) ?? '',
         defaultValue: variableText(row.RDB$CONFIG_DEFAULT),
         source: variableText(row.RDB$CONFIG_SOURCE)
      }))
   );
}

/** The row of MON$DATABASE (Firebird 3, or RDB$CONFIG not readable): one setting per field, MON$ prefix dropped */
export function mapFirebirdDatabaseInfo (row: Record<string, unknown>): ServerVariablesResult {
   return variablesResult(
      ['name', 'value'],
      Object.entries(row)
         .filter(([, value]) => value !== null && value !== undefined)
         .map(([field, value]) => ({
            name: field.replace(/^MON\$/, ''),
            value: value instanceof Date ? value.toISOString() : variableText(value)
         }))
   );
}

/** Where a statement failed: Firebird writes line and column in the message */
export function firebirdErrorHints (err: unknown): ErrorHints | null {
   const position = /line (\d+), column (\d+)/i.exec(errorMessage(err));
   return position ? { line: Number(position[1]), column: Number(position[2]) } : null;
}

export interface TriggerGenerator {
   generator: string;
   /** Step of GEN_ID, null for NEXT VALUE FOR (the increment of the generator) */
   step: number | null;
}

const IDENT = '"(?:[^"]|"")+"|[A-Za-z][\\w$]*';
const objectName = (name: string) => name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name.toUpperCase();

/**
 * Columns a trigger numbers with a generator (`NEW.ID = GEN_ID(G, 1)`, `NEXT VALUE FOR G`, also inside an expression
 * as COALESCE): the classic way of Firebird before identity columns. Comments and strings are skipped, generators that
 * go down ignored.
 */
export function triggerGenerators (source: string): Map<string, TriggerGenerator> {
   const code = source.replace(/"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, match => match.startsWith('"') ? match : ' ');
   const generators = new Map<string, TriggerGenerator>();
   const assignment = new RegExp(`\\bNEW\\s*\\.\\s*(${IDENT})\\s*=([^;]*)`, 'gi');
   const genId = new RegExp(`\\bGEN_ID\\s*\\(\\s*(${IDENT})\\s*,\\s*([+-]?\\d+)\\s*\\)`, 'i');
   const nextValue = new RegExp(`\\bNEXT\\s+VALUE\\s+FOR\\s+(${IDENT})`, 'i');
   for (const [, column, expression] of code.matchAll(assignment)) {
      const byGenId = expression.match(genId);
      const byNext = expression.match(nextValue);
      const found = byGenId && (!byNext || byGenId.index < byNext.index)
         ? { generator: objectName(byGenId[1]), step: Number(byGenId[2]) }
         : byNext ? { generator: objectName(byNext[1]), step: null } : null;
      if (found && (found.step === null || found.step > 0) && !generators.has(objectName(column)))
         generators.set(objectName(column), found);
   }
   return generators;
}
