/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable no-useless-escape */
import { lineString, point, polygon } from '@turf/helpers';
import { BIT, BLOB, DATE, DATETIME, DOUBLE, FLOAT, IS_MULTI_SPATIAL, NUMBER, SPATIAL, STRUCTURED_TEXT, TEXT_SEARCH } from 'common/fieldTypes';
import { ClientCode } from 'common/interfaces/antares';
import { dateTimePattern, formatDateTime, fractionDigits, hasUtcOffset, isValidDateTime } from 'common/libs/dates';
import { doubleLiteral } from 'common/libs/exactDouble';
import { pgArrayText } from 'common/libs/pgArrays';
import { quoteWithNul } from 'common/libs/quoteWithNul';

import customizations from '../customizations';
import { getArrayDepth } from './getArrayDepth';
import hexToBinary, { HexChar } from './hexToBinary';

export { querySplitter, removeComments, removeOuterComments } from './sqlScanner';

/**
 * Escapes a string for safe use in SQL queries.
 *
 * @param {string} string - The string to escape.
 * @returns {string} - The escaped string.
 */
export const sqlEscaper = (string: string): string => {
   // eslint-disable-next-line no-control-regex
   const pattern = /[\0\x08\x09\x1a\n\r"'\\\%]/gm;
   const regex = new RegExp(pattern);
   return string.replace(regex, char => {
      const m = ['\\0', '\\x08', '\\x09', '\\x1a', '\\n', '\\r', '\'', '\"', '\\', '\\\\', '%'];
      const r = ['\\\\0', '\\\\b', '\\\\t', '\\\\z', '\\\\n', '\\\\r', '\\\'', '\\\"', '\\\\', '\\\\\\\\', '\%'];
      return r[m.indexOf(char)] || char;
   });
};

/**
 * Converts a value into a GeoJSON object based on its type.
 *
 * @param {any} val - The value to convert.
 * @returns {object} - The generated GeoJSON object.
 */
export const objectToGeoJSON = (val: any) => {
   if (Array.isArray(val)) {
      if (getArrayDepth(val) === 1)
         return lineString(val.reduce((acc, curr) => [...acc, [curr.x, curr.y]], []));
      else
         return polygon(val.map(arr => arr.reduce((acc: any, curr: any) => [...acc, [curr.x, curr.y]], [])));
   }
   else
      return point([val.x, val.y]);
};

/**
 * Escapes and wraps a string in quotes for safe use in SQL queries.
 *
 * @param {string} val - The string to process.
 * @param {ClientCode} client - The database type (e.g., 'pg', 'mysql').
 * @returns {string} - The escaped and quoted string.
 */
export const escapeAndQuote = (val: string, client: ClientCode) => {
   const { stringsWrapper: sw, stringsPrefix = '' } = customizations[client];

   if (client === 'sqlite') return quoteWithNul(val, 'char(0)');
   if (client === 'duckdb') return quoteWithNul(val, 'chr(0)');

   // Standard SQL (PostgreSQL with standard_conforming_strings, SQLite, Firebird, SQL Server):
   // backslash is a literal character, quotes are escaped by doubling them
   if (sw === '\'')
      return `${stringsPrefix}'${val.replaceAll('\'', '\'\'')}'`;

   // eslint-disable-next-line no-control-regex
   const CHARS_TO_ESCAPE = sw === '"' ? /[\0\b\t\n\r\x1a"'\\]/g : /[\0\b\t\n\r\x1a'\\]/g;
   const CHARS_ESCAPE_MAP: Record<string, string> = {
      '\0': '\\0',
      '\b': '\\b',
      '\t': '\\t',
      '\n': '\\n',
      '\r': '\\r',
      '\x1a': '\\Z',
      '\'': '\\\'',
      '\\': '\\\\'
   };

   if (sw === '"')
      CHARS_ESCAPE_MAP['"'] = '\\"';

   let chunkIndex = CHARS_TO_ESCAPE.lastIndex = 0;
   let escapedVal = '';
   let match;

   while ((match = CHARS_TO_ESCAPE.exec(val))) {
      escapedVal += val.slice(chunkIndex, match.index) + CHARS_ESCAPE_MAP[match[0]];
      chunkIndex = CHARS_TO_ESCAPE.lastIndex;
   }

   if (chunkIndex === 0)
      return `${sw}${val}${sw}`;

   if (chunkIndex < val.length)
      return `${sw}${escapedVal + val.slice(chunkIndex)}${sw}`;

   return `${sw}${escapedVal}${sw}`;
};

/**
 * A value of a numeric column with the digits it was read with: as a JS number a DECIMAL would lose some.
 * Not everything is a number there ('$1.50', NaN, the texts of SQLite): the rest is quoted.
 */
export const numberToSql = (value: unknown, client: ClientCode, type?: string): string => {
   const text = String(value);
   if (/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(text))
      return DOUBLE.includes(type?.toUpperCase()) ? doubleLiteral(text, customizations[client].roundsDoubles) : text;
   return escapeAndQuote(text, client);
};

/**
 * Converts a value into a SQL string based on the field type and database type.
 *
 * @param {object} args - Arguments containing the value, database type, and field type.
 * @returns {string} - The generated SQL string.
 */
export const valueToSqlString = (args: {
   val: any;
   client: ClientCode;
   field: { type: string; datePrecision?: number; precision?: number | false; isArray?: boolean };
}): string => {
   let parsedValue;
   const { val, client, field } = args;
   const { stringsWrapper: sw } = customizations[client];

   if (val === null)
      parsedValue = 'NULL';
   else if (typeof val === 'number' && [...DATE, ...DATETIME].includes(field.type))
      parsedValue = String(val); // Numeric SQLite dates (Julian day, Unix time), not milliseconds
   else if (DATE.includes(field.type)) {
      parsedValue = isValidDateTime(val)
         ? escapeAndQuote(formatDateTime(val, 'YYYY-MM-DD'), client)
         : val;
   }
   else if (DATETIME.includes(field.type)) {
      // Not every driver tells the precision of a column: without it, the value keeps the digits it has
      const precision = field.datePrecision ?? fractionDigits(val);
      // With an offset it's written as it is: the local time without it would be another instant where it's read
      parsedValue = isValidDateTime(val) && !hasUtcOffset(val)
         ? escapeAndQuote(formatDateTime(val, dateTimePattern(precision)), client)
         : escapeAndQuote(val, client);
   }
   // The export of all the rows has only the type of the result, that doesn't tell the arrays
   else if (field.isArray || (Array.isArray(val) && ![...STRUCTURED_TEXT, ...SPATIAL].includes(field.type)))
      parsedValue = escapeAndQuote(Array.isArray(val) ? pgArrayText(val) : String(val), client);
   else if (TEXT_SEARCH.includes(field.type))
      parsedValue = `'${val.replaceAll('\'', '\'\'')}'`;
   else if (BIT.includes(field.type) && (typeof val === 'number' || typeof val === 'boolean'))
      parsedValue = String(Number(val)); // SQL Server BIT: 0/1
   else if (BIT.includes(field.type))
      parsedValue = `b'${hexToBinary(Buffer.from(new Uint8Array(Object.values(val))).toString('hex') as undefined as HexChar[])}'`;
   else if (BLOB.includes(field.type)) {
      let buffer: Buffer;
      if (val instanceof Uint8Array)
         buffer = Buffer.from(val);
      else
         buffer = val;

      parsedValue = customizations[client].blobLiteral.replaceAll('{hex}', () => buffer.toString('hex').toUpperCase());
   }
   else if ([...NUMBER, ...FLOAT].includes(field.type))
      parsedValue = numberToSql(val, client, field.type);
   else if (SPATIAL.includes(field.type)) {
      let geoJson;
      if (IS_MULTI_SPATIAL.includes(field.type)) {
         const features = [];
         for (const element of val)
            features.push(objectToGeoJSON(element));

         geoJson = {
            type: 'FeatureCollection',
            features
         };
      }
      else
         geoJson = objectToGeoJSON(val);

      parsedValue = `ST_GeomFromGeoJSON('${JSON.stringify(geoJson)}')`;
   }
   else if (typeof val === 'number' && STRUCTURED_TEXT.includes(field.type))
      parsedValue = escapeAndQuote(String(val), client); // A JSON that is only a number
   else if (val === '') parsedValue = `${sw}${sw}`;
   else {
      parsedValue = typeof val === 'string'
         ? escapeAndQuote(val, client)
         : typeof val === 'object'
            ? escapeAndQuote(JSON.stringify(val), client)
            : typeof val === 'number'
               ? numberToSql(val, client, field.type) // Types with another name in the result of a query, as FLOAT8
               : val;
   }

   return parsedValue;
};

/**
 * Converts a JSON array into an SQL INSERT query.
 *
 * @param {object} args - Arguments containing the JSON data, database type, fields, and options.
 * @returns {string} - The generated SQL INSERT query.
 */
export const jsonToSqlInsert = (args: {
   json: Record<string, any>[];
   client: ClientCode;
   fields: Record<string, { type: string; datePrecision: number }>;
   table: string;
   options?: { sqlInsertAfter: number; sqlInsertDivider: 'bytes' | 'rows' };
}) => {
   const { client, json, fields, table, options } = args;
   const sqlInsertAfter = options && options.sqlInsertAfter ? options.sqlInsertAfter : 1;
   const sqlInsertDivider = options && options.sqlInsertDivider ? options.sqlInsertDivider : 'rows';
   const { elementsWrapper: ew } = customizations[client];
   const quote = (name: string) => `${ew}${name.replaceAll(ew, ew + ew)}${ew}`;
   const fieldNames = Object.keys(json[0]).map(key => quote(key.split('.').pop()));
   let insertStmt = `INSERT INTO ${quote(table)} (${fieldNames.join(', ')}) VALUES `;
   let insertsString = '';
   let queryLength = 0;
   let rowsWritten = 0;

   for (const row of json) {
      const values = [];

      values.push(Object.keys(row).map(key => (
         valueToSqlString({ val: row[key], client, field: fields[key] })
      )));

      if (
         (sqlInsertDivider === 'bytes' && queryLength >= sqlInsertAfter * 1024) ||
         (sqlInsertDivider === 'rows' && rowsWritten === sqlInsertAfter)
      ) {
         insertsString += insertStmt + ';';
         insertStmt = `\nINSERT INTO ${quote(table)} (${fieldNames.join(', ')}) VALUES `;
         rowsWritten = 0;
      }
      rowsWritten++;

      if (rowsWritten > 1) insertStmt += ',\n';

      insertStmt += `(${values.join(',')})`;
      queryLength = insertStmt.length;
   }

   if (rowsWritten > 0)
      insertsString += insertStmt + ';';

   return insertsString;
};
