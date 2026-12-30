import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { bytesText } from 'common/libs/binaryValue';

type Row = Record<string, unknown>;
type Fields = Record<string, { type: string }>;
type NumberReader = (source: string, value: number) => unknown;

/** Not in the types of TypeScript yet: a number written with the text given */
const { rawJSON } = JSON as unknown as { rawJSON: (text: string) => unknown };

/** The value of a JSON text, its numbers given by `readNumber`; the text itself if it's not valid */
const parse = (text: string, readNumber: NumberReader): unknown => {
   try {
      return JSON.parse(text, ((_key: string, value: unknown, context: { source: string }) =>
         typeof value === 'number' ? readNumber(context.source, value) : value) as (key: string, value: unknown) => unknown);
   }
   catch {
      return text;
   }
};

/** The number if it has the digits of its text, that a longer one would lose */
const shortNumber: NumberReader = (source, value) =>
   Number.isFinite(value) && source.replace(/e.*$/i, '').replace(/\D/g, '').replace(/^0+/, '').length <= 15 ? value : source;

/** The value of a JSON text, whose numbers JSON.stringify() writes with all their digits; the text itself if it's not valid */
export const exactJsonValue = (text: string) => parse(text, source => rawJSON(source));

export const isValidJson = (text: string) => {
   try {
      JSON.parse(text);
      return true;
   }
   catch {
      return false;
   }
};

/** A JSON text that is not a number: those are found as in the other columns, with their indexes */
export const isJsonText = (text: string) => /^\s*[[{"tfn]/.test(text) && isValidJson(text);

const withParsedColumns = (rows: object[], fields: Fields | undefined, client: ClientCode | undefined, readNumber: NumberReader): object[] => {
   if (!fields || !client || !customizations[client].nestedJsonExport) return rows;
   const keys = Object.keys(fields).filter(key => ['JSON', 'JSONB'].includes(fields[key]?.type?.toUpperCase()));
   if (!keys.length) return rows;

   return rows.map(row => {
      const parsed: Row = { ...row };
      for (const key of keys)
         if (typeof parsed[key] === 'string') parsed[key] = parse(parsed[key], readNumber);
      return parsed;
   });
};

const withBytesAsText = (rows: object[]): object[] => rows.map(row => Object.values(row).some(value => value instanceof Uint8Array)
   ? Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof Uint8Array ? bytesText(value) : value]))
   : row);

/**
 * Rows for JSON.stringify(): the JSON columns, read as text, are part of the output, with all the digits of their numbers.
 * The bytes are a text, as in a CSV
 */
export const rowsWithNestedJson = (rows: object[], fields?: Fields, client?: ClientCode) =>
   withBytesAsText(withParsedColumns(rows, fields, client, source => rawJSON(source)));

/** Rows with the JSON columns as values. The numbers that JavaScript would round are texts, as the BIGINT and the DECIMAL ones */
export const rowsWithJsonValues = (rows: object[], fields?: Fields, client?: ClientCode) =>
   withBytesAsText(withParsedColumns(rows, fields, client, shortNumber));
