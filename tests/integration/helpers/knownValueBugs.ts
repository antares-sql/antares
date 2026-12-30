import { EngineName } from './engines';

/** How a value is lost: written as another one with no message, or not written (an error, or a row not found) */
export interface ValueBug { changed?: string[]; refused?: string[] }

/**
 * Bugs still to fix, by "type value" and way (see valueIntegrity.spec.ts). The test fails also when one is fixed: take it away.
 * The causes: a null of a JSON file is NULL, also for a JSON column;
 * the text Infinity typed or imported in a numeric column of SQLite is taken for the number, as written by the other engines;
 * the zeros at the end of the seconds are lost in a timestamp of Parquet, that is the same instant;
 * yes and no of a file are booleans for a BOOLEAN column, also in SQLite that could have them as texts;
 * a sql_variant with a number is never equal to a text, and a spatial value of SQL Server can't be compared with one.
 */
export const knownValueBugs: Partial<Record<EngineName, Record<string, ValueBug>>> = {
   mysql: {
      'JSON \'null\'': { changed: ['json'] },
      'FLOAT 0.1': { refused: ['find'] }
   },
   maria: {
      'JSON \'null\'': { changed: ['json'] },
      'FLOAT 0.1': { refused: ['find'] }
   },
   pg: {
      'JSON \'null\'': { changed: ['json'] },
      'JSONB \'null\'': { changed: ['json'] },
      'JSON \'12\'': { refused: ['find'] },
      'REAL 0.1': { refused: ['find'] },
      'XML \'<a b="1">x &amp; y</a>\'': { refused: ['find'] }
   },
   sqlite: {
      'REAL \'NaN\'': { changed: ['parquet'] },
      'REAL \'Infinity\'': { changed: ['edit', 'insert', 'csv', 'json', 'parquet'] },
      'DATETIME \'2024-05-01 10:30:00.500\'': { changed: ['parquet'] },
      'BOOLEAN \'yes\'': { changed: ['csv', 'json', 'parquet'] }
   },
   mssql: {
      'GEOMETRY geometry::STGeomFromText(\'POINT(1.5 -2)\', 3857)': { refused: ['find'] },
      'GEOGRAPHY geography::STGeomFromText(\'POINT(9.19 45.46)\', 4326)': { refused: ['find'] },
      'SQL_VARIANT CAST(12345678901234567890.0123456789 AS DECIMAL(30,10))': { refused: ['find'] }
   }
};
