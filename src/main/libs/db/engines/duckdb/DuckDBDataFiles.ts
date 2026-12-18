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
}

/** What to select from to read the file */
export function dataFileSource (dialect: DuckDBDialect, file: string, options?: CsvOptions | null, { sampleRows, numbers }: CsvDetection = {}): string {
   const params = [
      ...(options && options.encoding !== DEFAULT_CSV.encoding ? [`encoding = ${dialect.quoteString(options.encoding)}`] : []),
      ...(options?.decimal === ',' ? ['decimal_separator = \',\'', 'thousands = \'.\''] : []),
      ...(numbers?.length ? [`types = {${numbers.map(name => `${dialect.quoteString(name)}: 'DOUBLE'`).join(', ')}}`] : []),
      ...(sampleRows ? [`sample_size = ${sampleRows}`] : [])
   ];
   const path = dialect.quoteString(file);
   return params.length ? `read_csv(${[path, ...params].join(', ')})` : path;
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
