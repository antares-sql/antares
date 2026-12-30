import { EngineName } from './engines';

/** How a value is lost: written as another one with no message, or not written (an error, or a row not found) */
export interface ValueBug { changed?: string[]; refused?: string[] }

/**
 * Bugs still to fix, by "type value" and way (see valueIntegrity.spec.ts). The test fails also when one is fixed: take it away.
 * The causes: SQL Server decimals and Firebird times are read by the drivers as JS values; the DuckDB that reads the
 * files guesses the types of the texts of a JSON, and reads its long decimals as doubles; NaN and Infinity are written unquoted by formatValue().
 */
export const knownValueBugs: Partial<Record<EngineName, Record<string, ValueBug>>> = {
   mysql: {
      'JSON \'null\'': { changed: ['json'] },
      'JSON \'"a"\'': { refused: ['json'] },
      'JSON \'[76561198012345679, 1.5]\'': { changed: ['json'] },
      'DOUBLE 1.7976931348623157e308': { changed: ['csv'] },
      'FLOAT 0.1': { refused: ['find'] },
      'BIT(12) b\'101000000001\'': { refused: ['csv', 'json', 'parquet'] },
      'VARCHAR(200) \'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   },
   maria: {
      'JSON \'null\'': { changed: ['json'] },
      'JSON \'"a"\'': { refused: ['json'] },
      'JSON \'[76561198012345679, 1.5]\'': { changed: ['json'] },
      'DOUBLE 1.7976931348623157e308': { changed: ['csv'] },
      'FLOAT 0.1': { refused: ['find'] },
      'BIT(12) b\'101000000001\'': { refused: ['csv', 'json', 'parquet'] },
      'JSON \'{"id": 76561198012345679, "n": 0.12345678901234567890}\'': { changed: ['json'] },
      'VARCHAR(200) \'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   },
   pg: {
      'JSON \'null\'': { changed: ['json'] },
      'JSON \'"a"\'': { refused: ['json'] },
      'JSON \'[76561198012345679, 1.5]\'': { changed: ['json'] },
      'JSONB \'null\'': { changed: ['json'] },
      'JSONB \'"a"\'': { refused: ['json'] },
      'JSONB \'[76561198012345679, 1.5]\'': { changed: ['json'] },
      'JSON \'12\'': { refused: ['find'] },
      'JSONB[] ARRAY[\'{"id": 76561198012345679, "n": 0.12345678901234567890}\', NULL, \'"a"\']::jsonb[]': { refused: ['csv', 'json', 'parquet'] },
      'MONEY \'92233720368547758.07\'::money': { refused: ['edit', 'insert'] },
      'REAL 0.1': { refused: ['find'] },
      'NUMERIC \'NaN\'': { refused: ['edit', 'insert'] },
      'DOUBLE PRECISION \'NaN\'': { changed: ['json'], refused: ['edit', 'insert'] },
      'DOUBLE PRECISION \'-Infinity\'': { changed: ['json'], refused: ['edit', 'insert'] },
      'TIME WITH TIME ZONE \'10:30:00.123456+05:30\'': { changed: ['parquet'] },
      'DATE \'infinity\'': { refused: ['sql', 'grid'] },
      'DATE \'0044-03-15 BC\'': { refused: ['sql', 'grid'] },
      'BIT(12) B\'101000000001\'': { refused: ['edit', 'insert', 'sql', 'grid'] },
      'JSON \'{"id": 76561198012345679, "n": 0.12345678901234567890}\'': { changed: ['json'] },
      'JSONB \'{"id": 76561198012345679, "n": 0.12345678901234567890}\'': { changed: ['json'] },
      'BIGINT[] ARRAY[9223372036854775807]': { refused: ['csv', 'json', 'parquet'] },
      'NUMERIC(30,10)[] ARRAY[12345678901234567890.0123456789]': { refused: ['csv', 'json', 'parquet'] },
      'DOUBLE PRECISION[] ARRAY[0.1234567890123456]': { refused: ['csv', 'json', 'parquet'] },
      'TEXT[] ARRAY[\'a,b\', \'"c"\', NULL, \'NULL\', \'\\\']': { refused: ['csv', 'json', 'parquet'] },
      'VARCHAR(200) \'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   },
   sqlite: {
      'REAL -9e999': { changed: ['csv', 'json', 'parquet'], refused: ['edit', 'find', 'insert'] },
      'REAL \'1 or 2\'': { changed: ['edit', 'insert'] },
      'DATETIME \'2024-05-01T10:30:00.5Z\'': { changed: ['json', 'parquet'] },
      'TEXT \'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   },
   firebird: {
      'TIME \'10:30:00.1234\'': { changed: ['edit', 'insert', 'sql', 'grid', 'csv', 'json', 'parquet'], refused: ['find'] },
      'TIMESTAMP \'2024-05-01 10:30:00.1234\'': { changed: ['edit', 'insert', 'sql', 'grid', 'csv', 'parquet'], refused: ['find', 'json'] },
      'DATE \'9999-12-31\'': { refused: ['find', 'csv', 'json'] },
      'VARCHAR(200) \'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   },
   mssql: {
      'DECIMAL(30,10) 12345678901234567890.0123456789': { changed: ['edit', 'insert', 'sql', 'grid', 'csv', 'json', 'parquet'], refused: ['find'] },
      'NUMERIC(38,18) 12345678901234567890.012345678901234567': { changed: ['edit', 'insert', 'sql', 'grid', 'csv', 'json', 'parquet'], refused: ['find'] },
      'MONEY 922337203685477.5807': { refused: ['edit', 'find', 'insert', 'sql', 'grid', 'csv', 'json', 'parquet'] },
      'FLOAT 1.7976931348623157e308': { refused: ['csv'] },
      'TIME(7) \'10:30:00.1234567\'': { changed: ['json', 'parquet'] },
      'DATETIME2 \'2024-05-01 10:30:00.1234567\'': { changed: ['parquet'] },
      'NVARCHAR(200) N\'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   },
   duckdb: {
      'HUGEINT 170141183460469231731687303715884105727': { refused: ['parquet'] },
      'DOUBLE \'NaN\'': { refused: ['edit', 'insert'] },
      'DOUBLE \'-Infinity\'': { refused: ['edit', 'insert'] },
      'INTERVAL \'1 day 00:00:00.123456\'': { changed: ['parquet'] },
      'VARCHAR \'2024-05-01T10:30:00Z\'': { changed: ['json'] }
   }
};
