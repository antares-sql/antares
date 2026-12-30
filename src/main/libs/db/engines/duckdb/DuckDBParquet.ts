/** A type name, not the name of a field of a STRUCT (followed by its type) nor a text between quotes */
const LOSSY_TYPES = /"(?:[^"]|"")*"|'(?:[^']|'')*'|\b(TIME WITH TIME ZONE|INTERVAL|U?HUGEINT)(?=[,)[]|$)/g;

const replaceTypes = (type: string, wideInteger: string) => type.replace(LOSSY_TYPES, (text, lossy?: string) => {
   if (!lossy) return text;
   return lossy.endsWith('HUGEINT') ? wideInteger : 'VARCHAR';
});

/**
 * Types to write a column of DuckDB to Parquet with, the first one that holds its values. Parquet has no time with an
 * offset (it becomes UTC) and DuckDB writes there the intervals without microseconds, the negative ones not at all, and
 * the integers of 128 bits as DOUBLE. The other types are kept: one is given, the column's own. Also inside nested types.
 */
export const parquetTypes = (type: string): string[] => [...new Set([replaceTypes(type, 'DECIMAL(38,0)'), replaceTypes(type, 'VARCHAR')])];
