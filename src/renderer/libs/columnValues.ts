import { BINARY, BIT, BLOB, FLOAT, NUMBER, SPATIAL, STRUCTURED_TEXT } from 'common/fieldTypes';
import { ClientCode } from 'common/interfaces/antares';
import { plainNumber } from 'common/libs/plainNumber';
import { escapeAndQuote, valueToSqlString } from 'common/libs/sqlUtils';

import { formatCellValue } from './cellText';

/** `sql`: a list for an IN (...); `lines`: plain text, a value per line */
export type ColumnValuesFormat = 'sql' | 'lines';

interface ColumnField {
   type: string;
   length?: number | false;
   datePrecision?: number;
}

/** Binary and spatial values have no text worth copying. The type of an expression may not tell they are binary */
export const canCopyValues = (type = '', values: unknown[]) => {
   type = type.toUpperCase();
   if ([...BLOB, ...BINARY, ...SPATIAL].includes(type)) return false;
   return BIT.includes(type) || !values.some(value => value instanceof Uint8Array);
};

const isNumber = (text: string) => /^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(text);

/** An array as PostgreSQL reads it: {1,NULL,"text"} */
const arrayText = (values: unknown[]): string => `{${values
   .map(value => Array.isArray(value) ? arrayText(value) : value === null ? 'NULL' : JSON.stringify(value))
   .join(',')}}`;

const sqlLiteral = (value: unknown, field: ColumnField, client: ClientCode): string => {
   if ([...NUMBER, ...FLOAT].includes(field.type.toUpperCase()) && ['number', 'bigint', 'string'].includes(typeof value)) {
      // As they are, decimals would lose digits; not everything is a number there: '$1.50', NaN, texts in SQLite
      const text = String(plainNumber(value));
      return isNumber(text) ? text : escapeAndQuote(text, client);
   }
   if (Array.isArray(value) && !STRUCTURED_TEXT.includes(field.type.toUpperCase())) return escapeAndQuote(arrayText(value), client);
   return String(plainNumber(valueToSqlString({ val: value, client, field })));
};

/** The values of a column as text, and how many they are */
export const columnValues = (values: unknown[], format: ColumnValuesFormat, field: ColumnField, client: ClientCode): { text: string; count: number } => {
   if (format === 'lines') {
      const lines = values.map(value => {
         if (value === null || value === undefined) return '';
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const text = plainNumber(formatCellValue(value as any, field.type, field.length));
         return typeof text === 'object' ? JSON.stringify(text) : String(text);
      });
      return { text: lines.join('\n'), count: lines.length };
   }

   // NOT IN with a NULL finds no rows
   const literals = values
      .filter(value => value !== null && value !== undefined)
      .map(value => sqlLiteral(value, field, client));
   return { text: literals.join(', '), count: literals.length };
};
