import { describe, expect, it } from 'vitest';

import { withExactValues } from '../../../src/main/libs/db/engines/sqlserver/exactValues';
import { SQLServerDialect } from '../../../src/main/libs/db/engines/sqlserver/SQLServerDialect';
import { moduleBody, moveModule, movePredicate, parseVersion, predicateObjects, referentialAction, returnsClause, typeLength, unwrapDefault } from '../../../src/main/libs/db/engines/sqlserver/SQLServerParsers';
import { formatTemporal } from '../../../src/main/libs/db/engines/sqlserver/SQLServerValues';

describe('SQL Server moduleBody', () => {
   it('returns the body after AS', () => {
      expect(moduleBody('CREATE VIEW [s].[v] AS\r\nSELECT 1 AS a\r\nFROM t')).toBe('SELECT 1 AS a\nFROM t');
      expect(moduleBody('CREATE TRIGGER t ON s.x AFTER INSERT, UPDATE AS\nBEGIN SET NOCOUNT ON; END')).toBe('BEGIN SET NOCOUNT ON; END');
   });

   it('skips AS inside parameters, quoted names, comments and EXECUTE AS', () => {
      const def = '/* AS */ CREATE PROCEDURE [dbo].[p AS q] @x INT = CAST(1 AS INT) -- AS\nWITH EXECUTE AS OWNER\nAS\nSELECT @x';
      expect(moduleBody(def)).toBe('SELECT @x');
      expect(moduleBody('CREATE FUNCTION f (@a INT) RETURNS @t TABLE (id INT) WITH EXECUTE AS CALLER AS BEGIN RETURN END')).toBe('BEGIN RETURN END');
      expect(moduleBody('CREATE FUNCTION f () RETURNS TABLE AS RETURN (SELECT 1 AS a)')).toBe('RETURN (SELECT 1 AS a)');
   });
});

describe('SQL Server predicates of the security policies', () => {
   it.each([
      ['([src].[f]([o],(1)))', '([d]].x].[f]([o],(1)))'],
      ['([SRC].[f]([src],session_context(N\'[src].[k]\')))', '([d]].x].[f]([src],session_context(N\'[src].[k]\')))'],
      ['([sec].[f]([src].[g]([o])))', '([sec].[f]([d]].x].[g]([o])))']
   ])('%s', (definition, expected) => {
      expect(movePredicate(definition, 'src', '[d]].x]')).toBe(expected);
   });

   it('finds the functions they use', () => {
      expect(predicateObjects('([a]].b].[f]([o],[dbo].[g]([x])))').map(({ schema, name }) => [schema, name])).toEqual([['a].b', 'f'], ['dbo', 'g']]);
   });
});

describe('SQL Server moveModule', () => {
   it.each([
      ['CREATE VIEW src.v AS SELECT * FROM src.t', 'CREATE VIEW [d].v AS SELECT * FROM src.t'],
      ['create or alter view [s r]].c] . [v]\nAS SELECT 1 AS a', 'create or alter view [d].[v]\nAS SELECT 1 AS a'],
      ['CREATE PROC p @a int AS EXEC src.q', 'CREATE PROC [d].p @a int AS EXEC src.q'],
      ['-- CREATE VIEW src.old\nCREATE FUNCTION /* the VIEW */ "src"."f"(@x int) RETURNS int AS BEGIN RETURN 1 END', '-- CREATE VIEW src.old\nCREATE FUNCTION /* the VIEW */ [d]."f"(@x int) RETURNS int AS BEGIN RETURN 1 END'],
      ['CREATE TRIGGER src.tr ON src.[on] AFTER INSERT AS UPDATE src.t SET a = 1', 'CREATE TRIGGER [d].tr ON [d].[on] AFTER INSERT AS UPDATE src.t SET a = 1'],
      ['CREATE TRIGGER tr ON città FOR DELETE AS SELECT 1', 'CREATE TRIGGER [d].tr ON [d].città FOR DELETE AS SELECT 1']
   ])('%s', (definition, expected) => {
      expect(moveModule(definition, '[d]')).toBe(expected);
   });

   it('writes the names given in place of the ones of the text', () => {
      expect(moveModule('create trigger s.[old one] on s.t after insert as select 1 from s.t', '[d]', { name: '[new]', table: '[u]' }))
         .toBe('create trigger [d].[new] on [d].[u] after insert as select 1 from s.t');
      expect(moveModule('CREATE VIEW v AS SELECT 1 AS a', '[d]', { name: '[w]' })).toBe('CREATE VIEW [d].[w] AS SELECT 1 AS a');
   });
});

describe('SQL Server returnsClause', () => {
   it('returns what follows RETURNS outside the parameters', () => {
      expect(returnsClause('CREATE FUNCTION f (@a INT = (SELECT 1)) RETURNS @t TABLE (n INT) AS BEGIN RETURN END')).toBe('@t TABLE (n INT) AS BEGIN RETURN END');
      expect(returnsClause('CREATE VIEW v AS SELECT 1')).toBe('');
   });
});

describe('SQL Server typeLength', () => {
   it('writes lengths as in SQL', () => {
      expect(typeLength('nvarchar', 100, 0, 0)).toBe('50');
      expect(typeLength('varbinary', -1, 0, 0)).toBe('MAX');
      expect(typeLength('decimal', 9, 10, 2)).toBe('10,2');
      expect(typeLength('datetime2', 8, 27, 7)).toBe('7');
      expect(typeLength('int', 4, 10, 0)).toBe('');
   });
});

describe('SQL Server metadata', () => {
   it('unwraps default and check definitions', () => {
      expect(unwrapDefault('((0))')).toBe('0');
      expect(unwrapDefault('(getdate())')).toBe('getdate()');
      expect(unwrapDefault('(N\'(x)\')')).toBe('N\'(x)\'');
      expect(unwrapDefault('((1)+(2))')).toBe('(1)+(2)');
      expect(unwrapDefault(null)).toBeNull();
   });

   it('writes referential actions as SQL', () => {
      expect(referentialAction('NO_ACTION')).toBe('NO ACTION');
      expect(referentialAction('SET_DEFAULT')).toBe('SET DEFAULT');
   });

   it('parses @@VERSION', () => {
      const version = 'Microsoft SQL Server 2022 (RTM-CU28) (KB5125472) - 16.0.4325.4 (X64) \n\tNov  4 2026 14:09:11 \n\tCopyright (C) 2022 Microsoft Corporation\n\tDeveloper Edition (64-bit) on Linux (Ubuntu 22.04.5 LTS) <X64>';
      expect(parseVersion(version)).toEqual({ name: 'Microsoft SQL Server 2022', number: '16.0.4325.4', arch: 'X64', os: 'Linux (Ubuntu 22.04.5 LTS) <X64>' });
   });
});

describe('SQL Server temporal values', () => {
   const date = (iso: string, nanosecondsDelta?: number) => Object.assign(new Date(iso), { nanosecondsDelta });

   it('formats each type with its precision', () => {
      expect(formatTemporal(date('2024-02-29T23:59:58.123Z', 0.0004567), 'datetime2', 7)).toBe('2024-02-29 23:59:58.1234567');
      expect(formatTemporal(date('2024-02-29T23:59:58.123Z', 0.0004567), 'datetime2', 2)).toBe('2024-02-29 23:59:58.12');
      expect(formatTemporal(date('2024-02-29T23:59:58.123Z'), 'datetime2', 0)).toBe('2024-02-29 23:59:58');
      expect(formatTemporal(date('2024-02-29T00:00:00Z'), 'date')).toBe('2024-02-29');
      expect(formatTemporal(date('1970-01-01T10:11:12.345Z'), 'time', 3)).toBe('10:11:12.345');
      expect(formatTemporal(date('2024-01-01T10:00:00.003Z'), 'datetime')).toBe('2024-01-01 10:00:00.003');
      expect(formatTemporal(date('2024-01-01T10:00:00Z'), 'smalldatetime')).toBe('2024-01-01 10:00:00');
      expect(formatTemporal(date('2024-01-01T08:00:00.5Z'), 'datetimeoffset', 3)).toBe('2024-01-01 08:00:00.500 +00:00');
   });
});

describe('SQL Server dates read by the driver', () => {
   /** What the reader of the driver gives for these bytes: here only the ones that are read again count */
   const read = (name: string, bytes: number[], scale?: number) =>
      withExactValues(() => ({ value: new Date('2024-05-01T08:30:00.120Z'), offset: bytes.length }) as never)(Buffer.from(bytes), 0, { type: { name }, scale } as never, {} as never).value;

   it('keep the offset of a DATETIMEOFFSET', () => {
      expect(read('DateTimeOffset', [8, 0, 0, 0, 0, 0, 0, 120, 0], 2)).toBe('2024-05-01 10:30:00.12 +02:00');
      expect(read('DateTimeOffset', [8, 0, 0, 0, 0, 0, 0, 0x2E, 0xFF], 0)).toBe('2024-05-01 05:00:00 -03:30');
   });

   it('keep in a sql_variant the type and the scale of the value', () => {
      const variant = (code: number, ...properties: number[]) => read('Variant', [0, 0, 0, 0, code, properties.length, ...properties, 120, 0]);
      expect(variant(0x28)).toBe('2024-05-01');
      expect(variant(0x29, 1)).toBe('08:30:00.1');
      expect(variant(0x2A, 3)).toBe('2024-05-01 08:30:00.120');
      expect(variant(0x2B, 2)).toBe('2024-05-01 10:30:00.12 +02:00');
      expect(variant(0x3A)).toBe('2024-05-01 08:30:00');
      expect(variant(0x3D)).toBe('2024-05-01 08:30:00.120');
   });
});

describe('SQL Server exact numeric values', () => {
   /** What the reader of the driver gives for these bytes, all of one value */
   const read = (name: string, bytes: number[], value: number, scale?: number) =>
      withExactValues(() => ({ value, offset: bytes.length }) as never)(Buffer.from(bytes), 0, { type: { name }, scale } as never, {} as never).value;
   const le = (value: bigint, length: number) => Array.from({ length }, (_, i) => Number((value >> BigInt(8 * i)) & 255n));

   it('have all their digits, with the scale of the column', () => {
      expect(read('DecimalN', [17, 1, ...le(123456789012345678900123456789n, 16)], 1.2e19, 10)).toBe('12345678901234567890.0123456789');
      expect(read('NumericN', [5, 0, ...le(5n, 4)], -0.05, 2)).toBe('-0.05');
      expect(read('NumericN', [5, 1, ...le(5000n, 4)], 5, 3)).toBe('5.000');
      expect(read('DecimalN', [5, 0, ...le(0n, 4)], -0, 2)).toBe('0.00');
      expect(read('MoneyN', [4, ...le(-1n, 4)], -0.0001)).toBe('-0.0001');
      expect(read('MoneyN', [8, ...le(0x7FFFFFFFn, 4), ...le(0xFFFFFFFFn, 4)], 9.2e14)).toBe('922337203685477.5807');
      expect(read('Money', [...le(-0x80000000n, 4), ...le(0n, 4)], -9.2e14)).toBe('-922337203685477.5808');
   });

   it('stay numbers without a scale, up to where a number is exact', () => {
      expect(read('DecimalN', [5, 1, ...le(7n, 4)], 7, 0)).toBe(7);
      expect(read('DecimalN', [9, 1, ...le(76561198012345679n, 8)], 76561198012345680, 0)).toBe('76561198012345679');
      expect(read('FloatN', [8, 0, 0, 0, 0, 0, 0, 0, 0], 1.5)).toBe(1.5);
   });
});

describe('SQL Server dialect', () => {
   const dialect = new SQLServerDialect();

   it('quotes identifiers and literals', () => {
      expect(dialect.quoteIdentifier('a]b')).toBe('[a]]b]');
      expect(dialect.quoteString('it\'s')).toBe('N\'it\'\'s\'');
      expect(dialect.literals.blob(Buffer.from([1, 255]))).toBe('0x01ff');
      expect(dialect.literals.boolean('true')).toBe('1');
      expect(dialect.literals.boolean(false)).toBe('0');
   });
});
