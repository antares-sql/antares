import { describe, expect, it, vi } from 'vitest';

import { formatValue } from '../../../src/main/libs/db/core/formatValue';
import { QueryDialect } from '../../../src/main/libs/db/core/QueryDialect';
import { FirebirdDialect } from '../../../src/main/libs/db/engines/firebird/FirebirdDialect';
import { MariaDBDialect, MySQLDialect } from '../../../src/main/libs/db/engines/mysql/MySQLDialect';
import { PostgreSQLDialect } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLDialect';
import { SQLiteDialect } from '../../../src/main/libs/db/engines/sqlite/SQLiteDialect';
import { SQLServerDialect } from '../../../src/main/libs/db/engines/sqlserver/SQLServerDialect';

const dialects: [string, QueryDialect][] = [
   ['mysql', new MySQLDialect()],
   ['maria', new MariaDBDialect()],
   ['pg', new PostgreSQLDialect()],
   ['sqlite', new SQLiteDialect()],
   ['firebird', new FirebirdDialect()]
];

const tricky = 'it\'s "quoted" \\ back\\slash 50% _ünïcødé_\nnew line';

describe.each(dialects)('%s literals', (_name, dialect) => {
   it('quotes strings', () => {
      expect(dialect.quoteString(tricky)).toMatchSnapshot();
   });

   it('renders blobs', () => {
      expect(dialect.literals.blob(Buffer.from([0, 1, 255, 104, 105]))).toMatchSnapshot();
      expect(dialect.literals.blob(Buffer.alloc(0))).toMatchSnapshot();
   });

   it('renders bits and rejects invalid ones', () => {
      expect(dialect.literals.bits('0101')).toBe('b\'0101\'');
      expect(() => dialect.literals.bits('01\' OR 1=1')).toThrow(/Invalid bit value/);
   });

   it('renders booleans', () => {
      expect([dialect.literals.boolean('true'), dialect.literals.boolean('false')]).toMatchSnapshot();
   });

   it('compares JSON', () => {
      expect(dialect.jsonEquals({ a: 'it\'s', b: [1, 2] })).toMatchSnapshot();
   });
});

describe('formatValue', () => {
   const dialect = new PostgreSQLDialect();
   const readFile = vi.fn(() => Buffer.from('hi'));
   const format = (type: string, value: unknown) => formatValue(dialect, type, value, { readFile });

   it('renders NULL before looking at the type', () => {
      expect(format('VARCHAR', null)).toEqual({ sql: 'NULL', reload: false });
      expect(format('BLOB', undefined)).toEqual({ sql: 'NULL', reload: false });
   });

   it('keeps numbers raw', () => {
      expect(format('INTEGER', '42')).toEqual({ sql: '42', reload: false });
      expect(format('NUMERIC', 1.5)).toEqual({ sql: '1.5', reload: false });
   });

   it('never runs the text of a number as SQL', () => {
      const number = (d: QueryDialect, value: unknown) => formatValue(d, 'DOUBLE', value, { readFile }).sql;
      for (const [, d] of [...dialects, ['mssql', new SQLServerDialect()] as [string, QueryDialect]]) {
         for (const plain of ['-1.5e-3', '.5', '+7', 1e21, 0]) expect(number(d, plain)).toBe(String(plain));
         expect(() => number(d, ' ')).toThrow('Invalid number');
      }
      expect(number(dialect, 'NaN')).toBe('\'NaN\'');
      expect(number(dialect, '1 or 2')).toBe('\'1 or 2\'');
      // Quoted, they could become 0
      expect(() => number(new MySQLDialect(), '1 or 2')).toThrow('Invalid number: 1 or 2');
      expect(() => number(new SQLServerDialect(), '-')).toThrow('Invalid number: -');
   });

   it('writes the infinities of SQLite as numbers, and finds them again', () => {
      const sqlite = new SQLiteDialect();
      expect(['Infinity', '-9e999', 'inf', 'NaN'].map(value => formatValue(sqlite, 'REAL', value, { readFile }).sql))
         .toEqual(['9e999', '-9e999', '9e999', '\'NaN\'']);
      expect(sqlite.textEquals('-9e999', { schema: 'main', table: 't', name: 'v' }))
         .toBe('IN (\'-9e999\', CASE typeof("v") WHEN \'real\' THEN -9e999 END)');
   });

   it('quotes text with the dialect', () => {
      expect(format('VARCHAR', 'it\'s').sql).toBe('\'it\'\'s\'');
      expect(format('TEXT', 'x').sql).toBe('\'x\'');
      expect(format('TINYTEXT', 'x').sql).toBe('\'x\'');
   });

   it('quotes structured text (JSON, JSONB, XML)', () => {
      expect(format('JSONB', '{"a":"it\'s"}').sql).toBe('\'{"a":"it\'\'s"}\'');
      expect(format('JSON', '[1,2]').sql).toBe('\'[1,2]\'');
      expect(format('XML', '<a/>').sql).toBe('\'<a/>\'');
   });

   it('reads BLOB files through the injected reader and asks for a reload', () => {
      expect(format('BYTEA', '/tmp/file.bin')).toEqual({ sql: 'decode(\'6869\', \'hex\')', reload: true });
      expect(readFile).toHaveBeenCalledWith('/tmp/file.bin');
   });

   it('renders an empty BLOB when no file is given', () => {
      readFile.mockClear();
      expect(format('BYTEA', '')).toEqual({ sql: 'decode(\'\', \'hex\')', reload: false });
      expect(readFile).not.toHaveBeenCalled();
   });

   it('asks for a reload after writing bits', () => {
      expect(format('BIT', '101')).toEqual({ sql: 'b\'101\'', reload: true });
   });

   it('renders booleans with the dialect', () => {
      expect(format('BOOLEAN', 'true').sql).toBe('true');
      expect(formatValue(new SQLiteDialect(), 'BOOLEAN', 'true', { readFile }).sql).toBe('1');
   });

   it('renders vectors from their text with the dialect', () => {
      const vector = (d: QueryDialect) => formatValue(d, 'VECTOR', '[1,2.5,3]', { readFile }).sql;
      expect(vector(new MySQLDialect())).toBe('STRING_TO_VECTOR(\'[1,2.5,3]\')');
      expect(vector(new MariaDBDialect())).toBe('VEC_FromText(\'[1,2.5,3]\')');
      // SQL Server converts it implicitly
      expect(vector(new SQLServerDialect())).toBe('N\'[1,2.5,3]\'');
   });

   it('quotes any other type as a string', () => {
      expect(format('DATE', '2026-01-01').sql).toBe('\'2026-01-01\'');
   });

   it('truncates Firebird timestamp fractions to its four-digit precision', () => {
      const firebird = new FirebirdDialect();
      expect(formatValue(firebird, 'TIMESTAMP WITH TIME ZONE', '2026-12-02 16:47:52.188000000199', { readFile }).sql)
         .toBe('\'2026-12-02 16:47:52.1880\'');
   });
});
