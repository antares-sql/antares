import { EngineName } from './engines';
import { BYTES } from './valueCases';

/** How a value is lost: written as another one with no message, or not written (an error, or a row not found) */
export interface ValueBug { changed?: string[]; refused?: string[] }

/** Bytes are exported in base64 to a CSV, as an object to a JSON, and imported as those texts: too long for a short column */
const binaryBugs = (value: string, long: string[], short: string[] = []): Record<string, ValueBug> => Object.fromEntries([
   ...long.map(type => [`${type} ${value}`, { changed: ['csv', 'json'] }]),
   ...short.map(type => [`${type} ${value}`, { refused: ['csv', 'json'] }])
]);

/**
 * Bugs still to fix, by "type value" and way (see valueIntegrity.spec.ts). The test fails also when one is fixed: take it away.
 * The causes: a null of a JSON file is NULL, also for a JSON column;
 * the text Infinity typed or imported in a numeric column of SQLite is taken for the number, as written by the other engines;
 * a sql_variant with a number is never equal to a text, and a spatial value of SQL Server can't be compared with one.
 */
export const knownValueBugs: Partial<Record<EngineName, Record<string, ValueBug>>> = {
   mysql: {
      ...binaryBugs(`X'${BYTES}'`, ['BLOB'], ['BINARY(16)', 'VARBINARY(20)']),
      'JSON \'null\'': { changed: ['json'] },
      'FLOAT 0.1': { refused: ['find'] },
      'BIT(12) b\'101000000001\'': { refused: ['csv', 'json', 'parquet'] }
   },
   maria: {
      ...binaryBugs(`X'${BYTES}'`, ['BLOB'], ['BINARY(16)', 'VARBINARY(20)']),
      'JSON \'null\'': { changed: ['json'] },
      'FLOAT 0.1': { refused: ['find'] },
      'BIT(12) b\'101000000001\'': { refused: ['csv', 'json', 'parquet'] }
   },
   pg: {
      ...binaryBugs(`'\\x${BYTES}'`, ['BYTEA']),
      'JSON \'null\'': { changed: ['json'] },
      'JSONB \'null\'': { changed: ['json'] },
      'JSON \'12\'': { refused: ['find'] },
      'JSONB[] ARRAY[\'{"id": 76561198012345679, "n": 0.12345678901234567890}\', NULL, \'"a"\']::jsonb[]': { refused: ['csv', 'json', 'parquet'] },
      'REAL 0.1': { refused: ['find'] },
      'TIME WITH TIME ZONE \'10:30:00.123456+05:30\'': { changed: ['parquet'] },
      'BIGINT[] ARRAY[9223372036854775807]': { refused: ['csv', 'json', 'parquet'] },
      'NUMERIC(30,10)[] ARRAY[12345678901234567890.0123456789]': { refused: ['csv', 'json', 'parquet'] },
      'DOUBLE PRECISION[] ARRAY[0.1234567890123456]': { refused: ['csv', 'json', 'parquet'] },
      'DOUBLE PRECISION[] ARRAY[\'NaN\', \'-Infinity\', 1.5]::float8[]': { refused: ['csv', 'json', 'parquet'] },
      'TEXT[] ARRAY[\'a,b\', \'"c"\', NULL, \'NULL\', \'\\\']': { refused: ['csv', 'json', 'parquet'] }
   },
   sqlite: {
      ...binaryBugs(`X'${BYTES}'`, ['BLOB']),
      'REAL \'NaN\'': { changed: ['parquet'] },
      'REAL \'Infinity\'': { changed: ['edit', 'insert', 'csv', 'json', 'parquet'] },
      'DATETIME \'2024-05-01T10:30:00.5Z\'': { changed: ['json', 'parquet'] }
   },
   firebird: binaryBugs(`X'${BYTES}'`, ['BLOB SUB_TYPE BINARY'], ['CHAR(16) CHARACTER SET OCTETS', 'VARCHAR(20) CHARACTER SET OCTETS']),
   mssql: {
      // An nvarchar is never converted to bytes
      ...binaryBugs(`0x${BYTES}`, [], ['BINARY(16)', 'VARBINARY(20)', 'VARBINARY(MAX)']),
      'GEOMETRY geometry::STGeomFromText(\'POINT(1.5 -2)\', 3857)': { refused: ['find'] },
      'GEOGRAPHY geography::STGeomFromText(\'POINT(9.19 45.46)\', 4326)': { refused: ['find'] },
      'SQL_VARIANT CAST(12345678901234567890.0123456789 AS DECIMAL(30,10))': { refused: ['find'] },
      'TIME(7) \'10:30:00.1234567\'': { changed: ['parquet'] },
      'DATETIME2 \'2024-05-01 10:30:00.1234567\'': { changed: ['parquet'] }
   },
   duckdb: {
      ...binaryBugs(`from_hex('${BYTES}')`, ['BLOB']),
      'HUGEINT 170141183460469231731687303715884105727': { refused: ['parquet'] },
      'INTERVAL \'1 day 00:00:00.123456\'': { changed: ['parquet'] }
   }
};
