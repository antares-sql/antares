import { describe, expect, it } from 'vitest';

import { SQLServerDialect } from '../../../src/main/libs/db/engines/sqlserver/SQLServerDialect';
import { moduleBody, moveModule, movePredicate, parseVersion, predicateObjects, referentialAction, returnsClause, typeLength, unwrapDefault } from '../../../src/main/libs/db/engines/sqlserver/SQLServerParsers';
import { convertRow, formatTemporal } from '../../../src/main/libs/db/engines/sqlserver/SQLServerValues';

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

describe('SQL Server exact numeric values', () => {
   it('keeps the digits of the column scale, as SQL Server shows them', () => {
      expect(convertRow([110277.3, 5, -0.1], [
         { type: 'decimal', scale: 2 },
         { type: 'numeric', scale: 3 },
         { type: 'decimal', scale: 4 }
      ])).toEqual(['110277.30', '5.000', '-0.1000']);
      expect(convertRow([12.5, 3], [{ type: 'money' }, { type: 'smallmoney' }])).toEqual(['12.5000', '3.0000']);
   });

   it('leaves the other values as they are', () => {
      expect(convertRow([7, 1.5, null, '42'], [
         { type: 'decimal', scale: 0 },
         { type: 'float' },
         { type: 'decimal', scale: 2 },
         { type: 'decimal', scale: 2 }
      ])).toEqual([7, 1.5, null, '42']);
   });
});

describe('SQL Server dialect', () => {
   const dialect = new SQLServerDialect();

   it('quotes identifiers and literals', () => {
      expect(dialect.quoteIdentifier('a]b')).toBe('[a]]b]');
      expect(dialect.quoteString('it\'s')).toBe('N\'it\'\'s\'');
      expect(dialect.blobLiteral(Buffer.from([1, 255]))).toBe('0x01ff');
      expect(dialect.booleanLiteral('true')).toBe('1');
      expect(dialect.booleanLiteral(false)).toBe('0');
   });
});
