import { describe, expect, it } from 'vitest';

import { dataFileSource, hasDecimalComma, otherEncodings } from '../../../src/main/libs/db/engines/duckdb/DuckDBDataFiles';
import { DuckDBDialect } from '../../../src/main/libs/db/engines/duckdb/DuckDBDialect';

const columns = (...types: string[]) => types.map((type, i) => ({ name: `c${i}`, type }));

describe('DuckDB data files', () => {
   it('source: the plain path, or read_csv with the options that are not the default', () => {
      const dialect = new DuckDBDialect();
      expect(dataFileSource(dialect, 'C:\\l\'uno.csv')).toBe('\'C:\\l\'\'uno.csv\'');
      expect(dataFileSource(dialect, 'a.csv', { encoding: 'utf-8', decimal: '.' })).toBe('\'a.csv\'');
      expect(dataFileSource(dialect, 'a.csv', { encoding: 'latin-1', decimal: ',' }))
         .toBe('read_csv(\'a.csv\', encoding = \'latin-1\', decimal_separator = \',\', thousands = \'.\')');
   });

   it('decimal comma only when it turns texts into numbers and touches nothing else', () => {
      expect(hasDecimalComma(columns('BIGINT', 'VARCHAR'), columns('BIGINT', 'DOUBLE'))).toBe(true);
      expect(hasDecimalComma(columns('VARCHAR', 'DATE'), columns('VARCHAR', 'DATE'))).toBe(false);
      expect(hasDecimalComma(columns('DOUBLE', 'VARCHAR'), columns('BIGINT', 'DOUBLE'))).toBe(false);
      expect(hasDecimalComma(columns('DATE', 'VARCHAR'), columns('BIGINT', 'DOUBLE'))).toBe(false);
      expect(hasDecimalComma(columns('VARCHAR'), [])).toBe(false);
   });

   it('encodings to try', () => {
      expect(otherEncodings(Buffer.from([0xFF, 0xFE]))).toEqual(['utf-16']);
      expect(otherEncodings(Buffer.from('no'))).toEqual(['latin-1', 'windows-1252']);
   });
});
