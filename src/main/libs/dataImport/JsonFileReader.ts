import type { DuckDBConnection } from '@duckdb/node-api';
import { BINARY, BIT, BLOB, DATE, DATETIME, LONG_TEXT, STRUCTURED_TEXT, TEXT, TIME } from 'common/fieldTypes';
import { isValidJson } from 'common/libs/exactJson';
import { isNestedType } from 'common/libs/importTypes';

import { DataFileColumn } from '../db/engines/duckdb/DuckDBDataFiles';
import { DuckDBDialect } from '../db/engines/duckdb/DuckDBDialect';
import { DuckDBFileInspector } from '../db/engines/duckdb/DuckDBFileInspector';
import { fileText, firstCharacter, jsonMembers, jsonValues } from './jsonValues';

/** A column of the file and what it's for */
export interface FileTarget {
   column: string;
   /** Type of the column of the table */
   type?: string;
   /** The JSON of the file is the one of the column: its texts keep their quotes. Elsewhere a JSON is written in a text */
   nestedJson?: boolean;
   /** The ISO dates are kept as written, with their T and their offset */
   datesAsText?: boolean;
}

type Cell = string | null;

const dialect = new DuckDBDialect();

const TEMPORAL = /^(?:DATE|TIME|TIMESTAMP)\b|^TIMESTAMP_/;
/** Every engine reads them as they are: no zone, year first */
const PLAIN_DATE = /^(?:\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?)?|\d\d:\d\d(?::\d\d(?:\.\d+)?)?)$/;
const DATE_WITH_OFFSET = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d(?::?\d\d)?)$/;

export const isJsonFile = (file: string) => /\.(?:json|jsonl|ndjson)(?:\.\w+)?$/i.test(file);

/** All the rows decide the columns: the keys found after the first ones would be left out in silence */
const jsonSource = (file: string, options = '') => `read_json(${dialect.quoteString(file)}, sample_size = -1${options})`;

export const jsonColumns = (files: DuckDBFileInspector, file: string) => files.describe(jsonSource(file));

export const jsonCount = (file: string) => `SELECT count(*) AS n FROM ${jsonSource(file)}`;

const isTemporalTarget = ({ type }: FileTarget) => [...DATE, ...DATETIME, ...TIME].includes(type);

/** The values of the file as written; the ones DuckDB has to convert (dates in other formats, lists for its own columns) as it gives them */
const isConverted = ({ type }: DataFileColumn, target: FileTarget, nestedAsJson: boolean) => {
   // The bytes too: the old versions exported them as an object
   const isTextTarget = [...TEXT, ...LONG_TEXT, ...STRUCTURED_TEXT, ...BLOB, ...BINARY, ...BIT].includes(target.type);
   return (TEMPORAL.test(type) && (!target.type || isTemporalTarget(target))) || (isNestedType(type) && type !== 'JSON' && !nestedAsJson && !isTextTarget);
};

/** Text of a value of the file for its column */
const cellText = (written: string | undefined, { type, nestedJson }: FileTarget): Cell => {
   if (written === undefined || written === 'null') return null;
   if (written[0] !== '"') return written;
   const text = JSON.parse(written) as string;
   // A text into a JSON column is a JSON text, but if it's a whole JSON object written in a text
   return nestedJson && STRUCTURED_TEXT.includes(type) && type !== 'XML' && !(/^\s*[[{]/.test(text) && isValidJson(text)) ? written : text;
};

/** Key of each column: DuckDB gives another name (id_1) to the keys that differ only in the case of the letters */
class ColumnKeys {
   private readonly _names: Set<string>;
   private readonly _columnOf = new Map<string, string>();

   constructor (names: Set<string>) {
      this._names = names;
   }

   column (key: string) {
      const known = this._columnOf.get(key);
      if (known) return known;
      let name = key;
      const isTaken = () => [...this._columnOf.values()].includes(name);
      for (let n = 1; !this._names.has(name) || isTaken(); n++) {
         if (n > this._names.size) throw new Error(`The key "${key}" of the file has no column`);
         name = `${key}_${n}`;
      }
      this._columnOf.set(key, name);
      return name;
   }
}

/** The rows of a JSON file, the values of the targets in their order */
export async function * jsonRows (
   connection: DuckDBConnection,
   files: DuckDBFileInspector,
   { file, nestedAsJson = false }: { file: string; nestedAsJson?: boolean },
   columns: DataFileColumn[],
   targets: FileTarget[]
): AsyncGenerator<Cell[][]> {
   const typeOf = new Map(columns.map(column => [column.name, column]));
   const converted = targets.map(target => isConverted(typeOf.get(target.column), target, nestedAsJson));
   const convertedColumns = targets.filter((_, i) => converted[i]).map(({ column }) => `${dialect.quoteIdentifier(column)}::VARCHAR`);

   // One column named json: the whole values (a list of numbers, objects with too many different keys), or the key of the objects
   const [whole] = columns.length === 1 && columns[0].name === 'json' ? await files.describe(jsonSource(file, ', records = false')) : [];
   const isWhole = whole?.type === columns[0]?.type;

   const count = async (sql: string) => Number((await connection.runAndReadAll(sql)).getRowsJS()[0][0]);
   // A list of rows, but also a list on each line
   const isArray = await firstCharacter(file) === '[' &&
      (!isWhole || await count(`SELECT count(*) FROM ${jsonSource(file, ', format = \'array\'')}`).catch((): null => null) === await count(jsonCount(file)));

   const keys = new ColumnKeys(new Set(columns.map(({ name }) => name)));
   const result = convertedColumns.length ? await connection.stream(`SELECT ${convertedColumns.join(', ')} FROM ${jsonSource(file)}`) : null;
   const chunks = result?.yieldRowsJs()[Symbol.asyncIterator]();
   let convertedRows: Cell[][] = [];
   let next = 0;
   const nextConverted = async () => {
      while (next === convertedRows.length) {
         const { done, value } = await chunks.next();
         if (done) throw new Error('The file changed while it was read');
         convertedRows = value as Cell[][];
         next = 0;
      }
      return convertedRows[next++];
   };

   let read = 0;
   try {
      for await (const values of jsonValues(fileText(file), isArray)) {
         const rows: Cell[][] = [];
         for (const value of values) {
            const written = new Map<string, string>();
            if (isWhole) written.set('json', value);
            else if (value[0] === '{')
               for (const [key, member] of jsonMembers(value)) written.set(keys.column(key), member);
            else if (value !== 'null') throw new Error('The JSON of the file is malformed');

            const fromDuckDB = result ? await nextConverted() : [];
            let position = 0;
            rows.push(targets.map((target, i) => {
               const text = cellText(written.get(target.column), target);
               const other = converted[i] ? fromDuckDB[position++] : text;
               const isDate = isTemporalTarget(target) || (converted[i] && TEMPORAL.test(typeOf.get(target.column).type));
               if (isDate && target.datesAsText && text !== null && (PLAIN_DATE.test(text) || DATE_WITH_OFFSET.test(text))) return text;
               return isDate && text !== null && PLAIN_DATE.test(text) ? text.replace('T', ' ') : other;
            }));
         }
         read += rows.length;
         yield rows;
      }
   }
   finally {
      result?.closeSync?.(); // It would block the connection
   }

   const total = await count(jsonCount(file));
   if (read !== total) throw new Error(`The file has ${total} rows, but ${read} were read`);
}
