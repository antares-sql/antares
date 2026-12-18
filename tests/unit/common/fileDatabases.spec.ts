import customizations from 'common/customizations';
import { buildDataFileQuery, isDataFile, isMemoryDatabase } from 'common/libs/fileDatabases';
import { describe, expect, it } from 'vitest';

const { duckdb, sqlite } = customizations;

describe('data files', () => {
   it('are recognized by extension, compressed ones included, whatever the case', () => {
      for (const file of ['a.parquet', 'C:\\dati\\VENDITE.CSV', '/tmp/a.b.jsonl', 'a.csv.gz', 'a.ndjson.zst'])
         expect(isDataFile(duckdb, file), file).toBe(true);
      for (const file of ['a.xlsx', 'a.sql', 'csv', 'a.gz', 'a.txt', 'parquet.duckdb'])
         expect(isDataFile(duckdb, file), file).toBe(false);
   });

   it('only on the engines that read them', () => {
      expect(isDataFile(sqlite, 'a.csv')).toBe(false);
   });

   it('query with the quoted path, special replacement patterns included', () => {
      expect(buildDataFileQuery(duckdb, 'C:\\dati\\l\'anno $& $1 {file}.csv')).toBe('SELECT * FROM \'C:\\dati\\l\'\'anno $& $1 {file}.csv\'');
   });
});

it('isMemoryDatabase', () => {
   expect(isMemoryDatabase(':memory:')).toBe(true);
   expect(isMemoryDatabase('')).toBe(false);
   expect(isMemoryDatabase(undefined)).toBe(false);
});
