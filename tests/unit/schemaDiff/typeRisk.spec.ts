import { ClientCode } from 'common/interfaces/antares';
import { TypeLimit, typeLimit, typeRisk } from 'common/libs/schemaDiff/typeRisk';
import { describe, expect, it } from 'vitest';

type Case = [ClientCode, string, string];

describe('type of a column changed in the destination', () => {
   it.each<Case>([
      ['mysql', 'int(11)', 'bigint'],
      ['mysql', 'int unsigned', 'bigint'],
      ['mysql', 'varchar(50)', 'varchar(100)'],
      ['mysql', 'varchar(50)', 'text'],
      ['mysql', 'enum(\'a\',\'b\')', 'enum(\'b\',\'a\',\'c\')'],
      ['mysql', 'decimal(10,2)', 'decimal(12,3)'],
      ['pg', 'character varying(50)', 'text'],
      ['pg', 'character varying(50)', 'character varying'],
      ['pg', 'integer', 'numeric(12,2)'],
      ['pg', 'integer', 'numeric'],
      ['pg', 'real', 'double precision'],
      ['pg', 'date', 'timestamp without time zone'],
      ['pg', 'timestamp(3) without time zone', 'timestamp(6) without time zone'],
      ['pg', 'integer', 'text'],
      ['mssql', 'nvarchar(50)', 'nvarchar(MAX)'],
      ['mssql', 'varchar(50)', 'nvarchar(50)'],
      ['firebird', 'VARCHAR(10)', 'VARCHAR(20)'],
      ['duckdb', 'INTEGER', 'HUGEINT']
   ])('%s: %s → %s is safe', (client, from, to) => {
      expect(typeRisk(client, from, to)).toBeNull();
   });

   it.each<Case>([
      ['mysql', 'bigint', 'int'],
      ['mysql', 'int', 'int unsigned'],
      ['mysql', 'varchar(100)', 'varchar(50)'],
      ['mysql', 'longtext', 'text'],
      ['mysql', 'enum(\'a\',\'b\')', 'enum(\'a\')'],
      ['mysql', 'decimal(12,2)', 'decimal(10,2)'],
      ['pg', 'text', 'character varying(50)'],
      ['pg', 'bigint', 'numeric(12,2)'],
      ['pg', 'numeric(10,0)', 'integer'],
      ['mssql', 'nvarchar(MAX)', 'nvarchar(50)']
   ])('%s: %s → %s can fail', (client, from, to) => {
      expect(typeRisk(client, from, to)).toEqual({ risk: 'mayFail', reason: 'shorterType' });
   });

   it.each<Case>([
      ['mysql', 'decimal(10,3)', 'decimal(10,2)'],
      ['mysql', 'decimal(10,2)', 'int'],
      ['mysql', 'datetime', 'date'],
      ['mysql', 'datetime(6)', 'datetime'],
      ['pg', 'double precision', 'real'],
      ['pg', 'double precision', 'numeric(10,2)'],
      ['pg', 'bigint', 'double precision'],
      ['pg', 'text', 'integer'],
      ['pg', 'timestamp with time zone', 'timestamp without time zone'],
      ['pg', 'point', 'box'],
      ['pg', 'integer[]', 'bigint'],
      ['mssql', 'nvarchar(50)', 'varchar(50)'],
      ['mysql', 'blob', 'text']
   ])('%s: %s → %s changes the values', (client, from, to) => {
      expect(typeRisk(client, from, to)).toEqual({ risk: 'losesData', reason: 'lossyConversion' });
   });
});

describe('values that don\'t fit in the new type', () => {
   it.each<[...Case, TypeLimit | null]>([
      ['mysql', 'varchar(100)', 'varchar(50)', { length: 50, isBytes: false, isText: true }],
      ['mysql', 'longtext', 'text', { length: 65535, isBytes: true, isText: true }],
      ['mysql', 'bigint', 'varchar(5)', { length: 5, isBytes: false, isText: false }],
      ['mssql', 'varchar(100)', 'varchar(50)', { length: 50, isBytes: true, isText: true }],
      ['mssql', 'nvarchar(MAX)', 'nvarchar(50)', { length: 50, isBytes: false, isText: true }],
      ['mysql', 'bigint', 'smallint', { min: '-32768', max: '32767' }],
      ['mysql', 'int', 'int unsigned', { min: '0', max: '4294967295' }],
      ['mssql', 'int', 'tinyint', { min: '0', max: '255' }],
      ['duckdb', 'HUGEINT', 'BIGINT', { min: '-9223372036854775808', max: '9223372036854775807' }],
      ['pg', 'numeric(10,2)', 'numeric(6,2)', { min: '-9999.99', max: '9999.99' }],
      ['pg', 'bigint', 'numeric(3,3)', { min: '-0.999', max: '0.999' }],
      ['pg', 'numeric(10,0)', 'integer', { min: '-2147483648', max: '2147483647' }],
      ['mysql', 'enum(\'a\',\'b\')', 'enum(\'a\',\'it\'\'s\')', { values: ['a', 'it\'s'] }],
      // Its values are lists
      ['mysql', 'set(\'a\',\'b\')', 'set(\'a\')', null],
      ['pg', 'text', 'integer', null]
   ])('%s: %s → %s', (client, from, to, limit) => {
      expect(typeLimit(client, from, to)).toEqual(limit);
   });
});
