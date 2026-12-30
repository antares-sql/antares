import { describe, expect, it } from 'vitest';

import { cellText, decimalType, typeCandidates } from '../../../src/main/libs/dataExport/parquetColumns';

describe('typeCandidates', () => {
   it('proposes the DuckDB types of each kind of column, text last', () => {
      expect(typeCandidates('INT')).toEqual(['BIGINT', 'UBIGINT', 'DECIMAL(38,0)', 'VARCHAR']);
      expect(typeCandidates('INT4')).toEqual(['BIGINT', 'UBIGINT', 'DECIMAL(38,0)', 'VARCHAR']);
      expect(typeCandidates('UBIGINT')).toEqual(['BIGINT', 'UBIGINT', 'DECIMAL(38,0)', 'VARCHAR']);
      expect(typeCandidates('NUMERIC')).toEqual(['DECIMAL', 'VARCHAR']);
      expect(typeCandidates('DECIMAL')).toEqual(['DECIMAL', 'VARCHAR']);
      expect(typeCandidates('MONEY')).toEqual(['DECIMAL', 'VARCHAR']);
      expect(typeCandidates('FLOAT8')).toEqual(['DOUBLE', 'VARCHAR']);
      expect(typeCandidates('DOUBLE PRECISION')).toEqual(['DOUBLE', 'VARCHAR']);
      expect(typeCandidates('BOOL')).toEqual(['BOOLEAN', 'VARCHAR']);
      expect(typeCandidates('BIT')).toEqual(['BOOLEAN', 'VARCHAR']);
      expect(typeCandidates('DATE')).toEqual(['DATE', 'VARCHAR']);
      expect(typeCandidates('TIME')).toEqual(['TIME', 'TIME_NS', 'VARCHAR']);
      expect(typeCandidates('TIMETZ')).toEqual(['VARCHAR']);
      expect(typeCandidates('DATETIME')).toEqual(['TIMESTAMP', 'TIMESTAMP_NS', 'VARCHAR']);
      expect(typeCandidates('DATETIME2')).toEqual(['TIMESTAMP', 'TIMESTAMP_NS', 'VARCHAR']);
      expect(typeCandidates('TIMESTAMPTZ')).toEqual(['TIMESTAMPTZ', 'VARCHAR']);
      expect(typeCandidates('DATETIMEOFFSET')).toEqual(['TIMESTAMPTZ', 'VARCHAR']);
      expect(typeCandidates('JSONB')).toEqual(['JSON', 'VARCHAR']);
      expect(typeCandidates('UNIQUEIDENTIFIER')).toEqual(['UUID', 'VARCHAR']);
      expect(typeCandidates('VARCHAR')).toEqual(['VARCHAR']);
      expect(typeCandidates(undefined)).toEqual(['VARCHAR']);
   });
});

describe('decimalType', () => {
   it('holds the widest value read, or gives up beyond 38 digits', () => {
      expect(decimalType(8, 2)).toBe('DECIMAL(10,2)');
      expect(decimalType(0, 0)).toBe('DECIMAL(1,0)');
      expect(decimalType(30, 10)).toBe(null);
   });
});

describe('cellText', () => {
   it('writes every value as text DuckDB reads back exactly', () => {
      expect(cellText(null)).toBe(null);
      expect(cellText(undefined)).toBe(null);
      expect(cellText('9.90')).toBe('9.90');
      expect(cellText(12.5)).toBe('12.5');
      expect(cellText(9007199254740993n)).toBe('9007199254740993');
      expect(cellText(true)).toBe('true');
      expect(cellText(new Date(2024, 4, 1, 10, 30, 0, 250))).toBe('2024-05-01 10:30:00.250');
      expect(cellText([1, 'a'])).toBe('[1,"a"]');
      expect(cellText({ big: 1n })).toBe('{"big":"1"}');
   });

   it('writes bytes as in the other files', () => {
      expect(cellText(Buffer.from([0, 15, 255]))).toBe('0x000FFF');
   });
});
