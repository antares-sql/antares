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
