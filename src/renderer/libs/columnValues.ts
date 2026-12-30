import { BINARY, BIT, BLOB, FLOAT, NUMBER, SPATIAL } from 'common/fieldTypes';
import { ClientCode } from 'common/interfaces/antares';
import { plainNumber } from 'common/libs/plainNumber';
import { literalsOf } from 'common/libs/sqlLiterals';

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

const sqlLiteral = (value: unknown, field: ColumnField, client: ClientCode): string => {
   const isNumeric = [...NUMBER, ...FLOAT].includes(field.type.toUpperCase());
   return literalsOf(client).ofColumn(isNumeric ? plainNumber(value) : value, field);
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
