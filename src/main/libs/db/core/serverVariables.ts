import { ServerVariable, ServerVariablesResult } from 'common/interfaces/antares';

/** Text of a value read from the server, undefined for NULL; CHAR padding trimmed */
export const variableText = (value: unknown): string | undefined => {
   if (value === null || value === undefined) return undefined;
   if (Buffer.isBuffer(value)) return value.toString().trim();
   return String(value).trim();
};

/**
 * Rows without undefined fields, and the columns of `order` filled by at least one row.
 * @param order every field the engine can fill, in display order
 */
export function variablesResult (order: (keyof ServerVariable)[], rows: ServerVariable[]): ServerVariablesResult {
   const compact = rows.map(row => Object.fromEntries(
      Object.entries(row).filter(([, value]) => value !== undefined)
   ) as unknown as ServerVariable);

   return {
      columns: order.filter(column => compact.some(row => row[column] !== undefined)),
      rows: compact
   };
}
