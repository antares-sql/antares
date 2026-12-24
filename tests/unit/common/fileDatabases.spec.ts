import customizations from 'common/customizations';
import { isCsvFile, isDataFile, isMemoryDatabase, tableNameOf } from 'common/libs/fileDatabases';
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

   it('csv and tsv have options, compressed or not', () => {
      expect(['a.csv', 'A.TSV', 'a.csv.gz'].every(isCsvFile)).toBe(true);
      expect(['a.parquet', 'a.json', 'csv.json'].some(isCsvFile)).toBe(false);
   });

   it('name of the table', () => {
      expect(tableNameOf(duckdb, 'C:\\dati\\Vendite 2024 (1).csv.gz')).toBe('Vendite_2024_1');
      expect(tableNameOf(duckdb, '/tmp/città.v2.parquet')).toBe('città_v2');
      expect(tableNameOf(duckdb, '/tmp/().csv')).toBe('data');
      // Engines that only import the files
      expect(tableNameOf({ dataImport: ['csv', 'csv.gz'] }, 'C:\\dati\\products.csv.gz')).toBe('products');
   });
});

it('isMemoryDatabase', () => {
   expect(isMemoryDatabase(':memory:')).toBe(true);
   expect(isMemoryDatabase('')).toBe(false);
   expect(isMemoryDatabase(undefined)).toBe(false);
});
