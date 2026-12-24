import { CsvEncoding, CsvOptions } from 'common/interfaces/dataFiles';

import { DuckDBDialect } from './DuckDBDialect';

export interface DataFileColumn {
   name: string;
   type: string;
}

export const DEFAULT_CSV: CsvOptions = { encoding: 'utf-8', decimal: '.' };

/** Error of a CSV in another encoding: DuckDB doesn't detect it */
export const isEncodingError = (err: unknown) => /not (?:utf-8|latin-1) encoded/i.test(String(err));

/**
 * Encodings to try, in order, on a file that is not UTF-8. The Latin-1 of DuckDB refuses the characters only Windows-1252
 * has (e.g. €), which is tried last: DuckDB has to download it.
 */
export const otherEncodings = (firstBytes: Uint8Array): CsvEncoding[] =>
   (firstBytes[0] === 0xFF && firstBytes[1] === 0xFE) || (firstBytes[0] === 0xFE && firstBytes[1] === 0xFF)
      ? ['utf-16']
      : ['latin-1', 'windows-1252'];

/** Rows DuckDB reads to choose the types of a CSV */
export const SAMPLE_ROWS = 20480;
/** With more rows, it takes the numbers with thousands separators for texts */
export const THOUSANDS_SAMPLE_ROWS = 2048;

export interface CsvDetection {
   sampleRows?: number;
   /** Columns of decimal numbers DuckDB would take for texts */
   numbers?: string[];
   /** Every value as written: the types DuckDB guesses are left out */
   text?: boolean;
}

/** What to select from to read the file */
export function dataFileSource (dialect: DuckDBDialect, file: string, options?: CsvOptions | null, { sampleRows, numbers, text }: CsvDetection = {}): string {
   const params = [
      ...csvParams(dialect, options),
      ...(text ? ['all_varchar = true'] : []),
      ...(numbers?.length ? [`types = {${numbers.map(name => `${dialect.quoteString(name)}: 'DOUBLE'`).join(', ')}}`] : []),
      ...(sampleRows ? [`sample_size = ${sampleRows}`] : [])
   ];
   const path = dialect.quoteString(file);
   return params.length ? `read_csv(${[path, ...params].join(', ')})` : path;
}

/** Encoding and number format of a CSV, as options of read_csv and sniff_csv */
function csvParams (dialect: DuckDBDialect, options?: CsvOptions | null): string[] {
   return [
      ...(options && options.encoding !== DEFAULT_CSV.encoding ? [`encoding = ${dialect.quoteString(options.encoding)}`] : []),
      ...(options?.decimal === ',' ? ['decimal_separator = \',\'', 'thousands = \'.\''] : [])
   ];
}

/** The formats of dates and timestamps DuckDB detects in a CSV */
export function csvFormatsQuery (dialect: DuckDBDialect, file: string, options?: CsvOptions | null): string {
   return `SELECT DateFormat AS date, TimestampFormat AS timestamp FROM sniff_csv(${[dialect.quoteString(file), ...csvParams(dialect, options)].join(', ')})`;
}

export interface CsvFormats {
   date?: string | null;
   timestamp?: string | null;
}

const NUMBER_TYPES = /^(?:U?(?:TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|BIGNUM|FLOAT|DOUBLE|DECIMAL\b.*)$/;

/**
 * A column of a CSV read as written, given as the preview shows it: numbers with the decimal point, dates and timestamps
 * in the ISO format. A value that doesn't follow the format of its column stays as written: the database judges it.
 */
export function csvTextValue (dialect: DuckDBDialect, { name, type }: DataFileColumn, options: CsvOptions | null, formats: CsvFormats): string {
   const column = dialect.quoteIdentifier(name);
   if (NUMBER_TYPES.test(type) && options?.decimal === ',') {
      const trimmed = `trim(${column})`;
      return `CASE WHEN regexp_full_match(${trimmed}, '[+-]?[0-9.]*(,[0-9]*)?') THEN replace(replace(${trimmed}, '.', ''), ',', '.') ELSE ${column} END`;
   }
   if (type === 'DATE' && formats.date)
      return `coalesce(try_strptime(${column}, ${dialect.quoteString(formats.date)})::DATE::VARCHAR, ${column})`;
   if (type.startsWith('TIMESTAMP') && formats.timestamp)
      return `coalesce(try_strptime(${column}, ${dialect.quoteString(formats.timestamp)})::VARCHAR, ${column})`;
   return column;
}

/**
 * The numbers of the file have the decimal comma: read that way, some texts become numbers and nothing else changes.
 * A column of numbers with the dot excludes it, it would lose its decimals.
 */
export function hasDecimalComma (withDot: DataFileColumn[], withComma: DataFileColumn[]): boolean {
   if (withDot.length !== withComma.length || withDot.some(({ type }) => type === 'DOUBLE')) return false;
   const changed = withDot.map((column, i) => [column.type, withComma[i].type]).filter(([dot, comma]) => dot !== comma);
   return changed.length > 0 && changed.every(([dot, comma]) => dot === 'VARCHAR' && comma === 'DOUBLE');
}
