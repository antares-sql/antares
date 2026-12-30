import { ARRAY, BINARY, BIT, BLOB, DATE, DATETIME, SPATIAL } from 'common/fieldTypes';
import { TableField } from 'common/interfaces/antares';
import { bytesText } from 'common/libs/binaryValue';
import { bitText } from 'common/libs/bitText';
import { dateTimePattern, formatDateTime, isValidDateTime } from 'common/libs/dates';
import { formatBytes } from 'common/libs/formatBytes';
import { mimeFromHex } from 'common/libs/mimeFromHex';
import { pgArrayText } from 'common/libs/pgArrays';
import { plainNumber } from 'common/libs/plainNumber';

/** Longest text shown in a cell of the grid */
export const CELL_TEXT_LENGTH = 250;

/** A value of a result row as it is shown and edited in the grid */
export const formatCellValue = (val: string | number | Date | number[], type: string, precision?: number | false) => {
   if (!val) return val;

   type = type.toUpperCase();

   // SQLite stores dates also as numbers (Julian day, Unix time): they are not milliseconds, show them as they are
   if (typeof val === 'number' && [...DATE, ...DATETIME].includes(type))
      return val;

   if ([...DATE, ...DATETIME].includes(type)) {
      // As the database has it: a DATE of SQLite can have a time
      if (typeof val === 'string')
         return val;

      if (DATE.includes(type))
         return isValidDateTime(val as Date) ? formatDateTime(val as Date, 'YYYY-MM-DD') : val;

      return isValidDateTime(val as Date) ? formatDateTime(val as Date, dateTimePattern(precision)) : val;
   }

   // The ones with a fixed length are mostly keys (UUID): their bytes say more than their size
   if ([...BINARY, 'CHAR-BINARY'].includes(type))
      return typeof val === 'string' ? val : Buffer.from(val as number[]).toString('hex');

   if (BLOB.includes(type)) {
      if (typeof val === 'string') return val;

      const buff = Buffer.from(val as unknown as ArrayBuffer);
      if (!buff.length) return '';

      const hex = buff.toString('hex').substring(0, 8).toUpperCase();
      return `${mimeFromHex(hex).mime} (${formatBytes(buff.length)})`;
   }

   if (BIT.includes(type)) {
      if (typeof val === 'string') return val;
      if (typeof val !== 'object') val = [Number(val)];
      return bitText(val as number[]).replace(/^0+(?=\d)/, '').padStart(Number(precision), '0');
   }

   if (ARRAY.includes(type))
      return Array.isArray(val) ? pgArrayText(val) : val;

   if (SPATIAL.includes(type))
      return val;

   if ((val as unknown) instanceof Uint8Array) return bytesText(val as unknown as Uint8Array);

   return typeof val === 'object' ? JSON.stringify(val) : val;
};

/** Text drawn in a cell, cut as in the grid (NULL is written by the style sheet) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const cellText = (value: any, field: Pick<TableField, 'type' | 'length'>): string => {
   if (value === null || value === undefined) return 'NULL';
   const shown = plainNumber(formatCellValue(value, field.type, field.length));
   const text = typeof shown === 'object' ? JSON.stringify(shown) : String(shown);
   return text.length > CELL_TEXT_LENGTH ? `${text.substring(0, CELL_TEXT_LENGTH)}...` : text;
};
