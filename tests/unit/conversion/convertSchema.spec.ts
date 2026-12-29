import { ClientCode } from 'common/interfaces/antares';
import { ConversionChoices, ModelColumn, ModelForeign, ModelIndex, ModelSchema, ModelTable, SchemaFacts } from 'common/interfaces/conversion';
import { columnModel, parseLabels, SourceField } from 'common/libs/conversion/columnModel';
import { convertSchema, neededChecks } from 'common/libs/conversion/convertSchema';
import { parseDefault } from 'common/libs/conversion/defaults';
import { describe, expect, it } from 'vitest';

interface TableParts { indexes?: ModelIndex[]; foreigns?: ModelForeign[]; checks?: string[]; skippedIndexes?: ModelTable['skippedIndexes']; comment?: string; hasRowSecurity?: boolean }

const table = (client: ClientCode, name: string, fields: SourceField[], parts: TableParts = {}): ModelTable => ({
   name, columns: fields.map(field => columnModel(client, field)) as ModelColumn[], indexes: [], foreigns: [], checks: [], skippedIndexes: [], ...parts
});
const schema = (client: ClientCode, ...tables: ModelTable[]): ModelSchema => ({ client, name: 's', tables, skippedObjects: [] });
const primary = (...columns: string[]): ModelIndex => ({ name: 'PRIMARY', type: 'PRIMARY', columns });
const foreign = (name: string, columns: string[], refTable: string, refColumns: string[], actions: Partial<ModelForeign> = {}): ModelForeign => ({
   name, columns, refSchema: 's', refTable, refColumns, onUpdate: 'NO ACTION', onDelete: 'NO ACTION', ...actions
});
const convert = (source: ModelSchema, client: ClientCode, facts?: SchemaFacts, choices?: ConversionChoices, version?: string) =>
   convertSchema(source, { client, version: { number: version } }, facts, choices);
const codes = (result: ReturnType<typeof convert>) => result.differences.map(({ code }) => code);

const int = (name = 'id', more: Partial<SourceField> = {}): SourceField => ({ name, type: 'INT', ...more });
const varchar = (name: string, charLength: number, more: Partial<SourceField> = {}): SourceField => ({ name, type: 'VARCHAR', charLength, ...more });

describe('conversion of a schema', () => {
   it('says nothing about a table that passes identical', () => {
      const source = schema('mysql', table('mysql', 't', [int('id', { autoIncrement: true }), varchar('name', 50, { default: '\'a\'', nullable: true })], {
         indexes: [primary('id'), { name: 'by_name', type: 'INDEX', columns: ['name'] }]
      }));
      const result = convert(source, 'pg');
      expect(result.differences).toEqual([]);
      expect(result.tables[0]).toEqual({
         source: 't',
         name: 't',
         columns: [
            { source: 'id', name: 'id', type: 'INTEGER', kind: 'integer', sourceKind: 'integer', nullable: false, autoIncrement: true },
            { source: 'name', name: 'name', type: 'CHARACTER VARYING(50)', kind: 'text', sourceKind: 'text', nullable: true, default: { kind: 'string', value: 'a' } }
         ],
         primaryKey: { name: 't_pk', columns: ['id'] },
         indexes: [{ type: 'INDEX', name: 'by_name', columns: ['name'] }],
         checks: [],
         foreigns: []
      });
   });

   it('reads the defaults of every engine', () => {
      const kinds = (client: ClientCode, ...values: string[]) => values.map(value => parseDefault(client, value));
      expect(kinds('mysql', '\'it\'\'s\'', 'NULL', '0', 'CURRENT_TIMESTAMP(3)', 'current_timestamp()', 'b\'101\'', '(uuid())')).toEqual([
         { kind: 'string', value: 'it\'s' }, { kind: 'null' }, { kind: 'number', value: '0' }, { kind: 'now' }, { kind: 'now' },
         { kind: 'number', value: '5' }, { kind: 'expression', value: '(uuid())' }
      ]);
      expect(kinds('pg', '\'a\'::character varying', '\'draft\'::s."My type"', 'now()', '\'-1\'::integer', 'NULL::numeric(10,2)', 'false', 'lower(\'A\'::text)')).toEqual([
         { kind: 'string', value: 'a' }, { kind: 'string', value: 'draft' }, { kind: 'now' }, { kind: 'string', value: '-1' }, { kind: 'null' },
         { kind: 'boolean', value: false }, { kind: 'expression', value: 'lower(\'A\'::text)' }
      ]);
      expect(kinds('mssql', 'N\'x\'', '((1.5))', 'sysdatetime()', 'newid()')).toEqual([
         { kind: 'string', value: 'x' }, { kind: 'number', value: '1.5' }, { kind: 'now' }, { kind: 'expression', value: 'newid()' }
      ]);
      expect(kinds('duckdb', 'CAST(\'a\' AS VARCHAR)', 'current_localtimestamp()')).toEqual([{ kind: 'string', value: 'a' }, { kind: 'now' }]);
      expect(kinds('firebird', '\'NOW\'', 'CURRENT_DATE')).toEqual([{ kind: 'now' }, { kind: 'now' }]);
      expect(parseLabels('\'a\',\'it\'\'s\',\'b\\\'c\',\'x,y\'')).toEqual(['a', 'it\'s', 'b\'c', 'x,y']);
   });

   it('writes the current time as the destination does, with the digits of its type', () => {
      const source = schema('mysql', table('mysql', 't', [
         { name: 'at', type: 'DATETIME', datePrecision: 3, default: 'CURRENT_TIMESTAMP(3)' },
         { name: 'day', type: 'DATETIME', default: '\'2024-01-01 00:00:00\'' },
         { name: 'zero', type: 'DATE', default: '\'0000-00-00\'' }
      ]));
      const { tables, differences } = convert(source, 'pg');
      expect(tables[0].columns.map(column => column.default)).toEqual([{ kind: 'expression', value: 'CURRENT_TIMESTAMP' }, { kind: 'string', value: '2024-01-01 00:00:00' }, undefined]);
      expect(differences).toEqual([{ code: 'defaultLost', level: 'lossy', table: 't', column: 'zero', from: '0000-00-00' }]);

      const back = schema('pg', table('pg', 't', [{ name: 'at', type: 'TIMESTAMP WITHOUT TIME ZONE', datePrecision: 6, default: 'now()' }]));
      expect(convert(back, 'mysql').tables[0].columns[0]).toMatchObject({ type: 'DATETIME(6)', default: { kind: 'expression', value: 'CURRENT_TIMESTAMP(6)' } });
   });

   it('takes TINYINT(1) for a boolean only if its rows are 0 and 1', () => {
      const source = schema('mysql', table('mysql', 't', [{ name: 'flag', type: 'TINYINT', numLength: 1, default: '\'1\'' }]));
      expect(neededChecks(source, { client: 'pg' })).toEqual({ t: { flag: ['boolean'] } });
      expect(convert(source, 'pg', { t: { flag: { outside: 0 } } }).tables[0].columns[0]).toMatchObject({ type: 'BOOLEAN', default: { kind: 'boolean', value: true } });
      expect(convert(source, 'pg', { t: { flag: { outside: 3 } } }).tables[0].columns[0]).toMatchObject({ type: 'SMALLINT', default: { kind: 'number', value: '1' } });
   });

   it('measures the decimals over the limit, and makes a text of the ones that do not fit', () => {
      const source = schema('pg', table('pg', 't', [{ name: 'n', type: 'NUMERIC' }]));
      expect(neededChecks(source, { client: 'mssql' })).toEqual({ t: { n: ['invalid', 'digits'] } });
      const typeOf = (maxAbs: string | null, scale: number | null) => convert(source, 'mssql', { t: { n: { maxAbs, scale, invalid: 0 } } });
      expect(typeOf('123456.789', 3).tables[0].columns[0].type).toBe('DECIMAL(38,3)');
      expect(typeOf(null, null).tables[0].columns[0].type).toBe('DECIMAL(38,12)');
      const text = typeOf('1'.repeat(37), 5);
      expect(text.tables[0].columns[0]).toMatchObject({ type: 'NVARCHAR(255)', kind: 'text' });
      expect(text.differences[0]).toMatchObject({ code: 'numberAsText', level: 'lossy' });
   });

   it('makes a text with a check of an ENUM', () => {
      const source = schema('mysql', table('mysql', 't', [{ name: 'Status', type: 'ENUM', enumValues: '\'new\',\'it\'\'s old\'', default: '\'new\'' }]));
      const { tables: [result], differences } = convert(source, 'pg');
      expect(result.columns[0]).toMatchObject({ type: 'CHARACTER VARYING(8)', kind: 'enum', default: { kind: 'string', value: 'new' } });
      expect(result.checks).toEqual([{ name: 't_Status_check', column: 'Status', values: ['new', 'it\'s old'] }]);
      expect(differences).toMatchObject([{ code: 'enumAsText', level: 'lossy' }]);
      // The empty text MySQL keeps for a refused value stays
      expect(convert(source, 'pg', { t: { Status: { invalid: 1 } } }).tables[0].checks[0].values).toEqual(['new', 'it\'s old', '']);
   });

   describe('values nobody else has', () => {
      const dates = (nullable: boolean, indexes: ModelIndex[] = []) => schema('mysql', table('mysql', 't', [{ name: 'day', type: 'DATE', nullable }], { indexes }));
      const facts = { t: { day: { invalid: 4 } } };

      it('become NULL where they can', () => {
         const { tables, differences } = convert(dates(true), 'pg', facts);
         expect(tables[0].columns[0]).toMatchObject({ nullable: true, invalidValue: null });
         expect(differences).toEqual([{ code: 'invalidAsNull', level: 'lossy', table: 't', column: 'day', count: 4 }]);
      });

      it('are asked to the user in a mandatory column', () => {
         const key = 'invalid:t.day';
         expect(convert(dates(false), 'pg', facts).differences).toEqual([
            { code: 'invalidValues', level: 'unresolved', table: 't', column: 'day', count: 4, key, solutions: ['nullable', 'date'], proposal: 'nullable' }
         ]);
         expect(convert(dates(false), 'pg', facts, { solutions: { [key]: 'nullable' } }).tables[0].columns[0]).toMatchObject({ nullable: true, invalidValue: null });
         const replaced = convert(dates(false), 'pg', facts, { solutions: { [key]: '1970-01-01' } });
         expect(replaced.tables[0].columns[0]).toMatchObject({ nullable: false, invalidValue: '1970-01-01' });
         expect(replaced.differences).toMatchObject([{ code: 'invalidReplaced', level: 'lossy' }]);
         expect(codes(convert(dates(false), 'pg', facts, { solutions: { [key]: '1970-99-01' } }))).toEqual(['invalidValues']);
      });

      it('can not become NULL in a primary key', () => {
         const [difference] = convert(dates(false, [primary('day')]), 'pg', facts, { solutions: { 'invalid:t.day': 'nullable' } }).differences;
         expect(difference).toMatchObject({ level: 'unresolved', solutions: ['date'] });
      });
   });

   it('keeps the numbering where the engine can, and tells where it is lost', () => {
      const composite = schema('mysql', table('mysql', 't', [int('id', { autoIncrement: true }), int('shop')], { indexes: [primary('shop', 'id'), { name: 'i', type: 'INDEX', columns: ['id'] }] }));
      expect(convert(composite, 'mssql').tables[0].columns[0].autoIncrement).toBe(true);
      const lost = convert(composite, 'sqlite');
      expect(lost.tables[0].columns[0].autoIncrement).toBeUndefined();
      expect(codes(lost)).toEqual(['autoIncrementLost']);
      const serial = schema('pg', table('pg', 't', [{ name: 'id', type: 'INTEGER', default: 'nextval(\'t_id_seq\'::regclass)' }], { indexes: [primary('id')] }));
      expect(convert(serial, 'mysql').tables[0].columns[0]).toMatchObject({ type: 'INT', autoIncrement: true });
   });

   it('tells everything of a column that is lost', () => {
      const source = schema('mysql', table('mysql', 't', [
         int('total', { generated: 'a * 2' }),
         { name: 'at', type: 'DATETIME', onUpdate: 'CURRENT_TIMESTAMP', comment: 'Changed' },
         varchar('uid', 36, { default: '(uuid())' })
      ], { checks: ['positive'], comment: 'Orders' }));
      const result = convert(source, 'sqlite');
      expect(codes(result)).toEqual(['generatedColumn', 'onUpdateLost', 'commentLost', 'defaultLost', 'checkSkipped', 'commentLost']);
      expect(result.differences.filter(({ level }) => level === 'adapted')).toEqual([]);
   });

   it('tells the tables whose rows were hidden by a policy', () => {
      const source = schema('pg', table('pg', 'open', [int('id')]), table('pg', 'closed', [int('id')], { hasRowSecurity: true }));
      expect(convert(source, 'mysql').differences.filter(({ code }) => code === 'rowSecurityLost')).toEqual([{ code: 'rowSecurityLost', level: 'lossy', table: 'closed' }]);
   });

   describe('indexes', () => {
      it('leave the NULLs out of the unique ones in SQL Server', () => {
         const source = schema('mysql', table('mysql', 't', [int('a', { nullable: true }), int('b')], { indexes: [{ name: 'u', type: 'UNIQUE', columns: ['a', 'b'] }] }));
         expect(convert(source, 'mssql').tables[0].indexes).toEqual([{ name: 'u', type: 'UNIQUE', columns: ['a', 'b'], where: [{ column: 'a', isNull: false }] }]);
         expect(convert(source, 'pg').tables[0].indexes).toEqual([{ name: 'u', type: 'UNIQUE', columns: ['a', 'b'] }]);
      });

      it('come back plain from SQL Server', () => {
         const source = schema('mssql', table('mssql', 't', [int('a', { nullable: true })], {
            indexes: [{ name: 'u', type: 'UNIQUE', columns: ['a'], where: '[a] IS NOT NULL' }, { name: 'i', type: 'INDEX', columns: ['a'], where: '[a]>(5)' }]
         }));
         const { tables, differences } = convert(source, 'mysql');
         expect(tables[0].indexes).toEqual([{ name: 'u', type: 'UNIQUE', columns: ['a'] }]);
         expect(differences).toEqual([{ code: 'partialIndex', level: 'excluded', table: 't', name: 'i', from: '[a]>(5)' }]);
      });

      it('shorten a long text if its values fit, or are left out', () => {
         const source = schema('pg', table('pg', 't', [{ name: 'code', type: 'TEXT' }], { indexes: [{ name: 'i', type: 'INDEX', columns: ['code'] }] }));
         expect(neededChecks(source, { client: 'mysql' })).toEqual({ t: { code: ['length'] } });
         const short = convert(source, 'mysql', { t: { code: { length: 40 } } });
         expect(short.tables[0]).toMatchObject({ columns: [{ type: 'VARCHAR(255)' }], indexes: [{ name: 'i' }] });
         expect(short.differences).toEqual([{ code: 'textShortened', level: 'adapted', table: 't', column: 'code', from: 'TEXT', to: '255' }]);
         expect(convert(source, 'mysql', { t: { code: { length: null } } }).tables[0].columns[0].type).toBe('VARCHAR(255)');
         const long = convert(source, 'mysql', { t: { code: { length: 5000 } } });
         expect(long.tables[0]).toMatchObject({ columns: [{ type: 'LONGTEXT' }], indexes: [] });
         expect(codes(long)).toEqual(['indexTooLong']);
      });

      it('take the name of the table when another one has it', () => {
         const make = (name: string) => table('mysql', name, [int('a')], { indexes: [{ name: 'by_a', type: 'INDEX', columns: ['a'] }] });
         const { tables, differences } = convert(schema('mysql', make('x'), make('y')), 'pg');
         expect(tables.map(({ indexes }) => indexes[0].name)).toEqual(['by_a', 'y_by_a']);
         expect(differences).toEqual([{ code: 'renamed', level: 'adapted', table: 'y', from: 'by_a', to: 'y_by_a' }]);
         expect(convert(schema('mysql', make('x'), make('y')), 'mssql').differences).toEqual([]);
         const taken = convertSchema(schema('mysql', make('x')), { client: 'pg', takenNames: [{ name: 'by_a', table: 'other' }] });
         expect(taken.tables[0].indexes[0].name).toBe('x_by_a');
      });
   });

   describe('names', () => {
      it('of indexes are cut, of tables and columns are asked', () => {
         const long = 'n'.repeat(70);
         const source = schema('mssql', table('mssql', long, [int(long)], { indexes: [{ name: long, type: 'INDEX', columns: [long] }] }));
         const result = convert(source, 'mysql');
         expect(result.differences).toMatchObject([
            { code: 'nameNotAllowed', level: 'unresolved', key: `table:${long}`, solutions: ['name'], proposal: 'n'.repeat(64) },
            { code: 'nameNotAllowed', level: 'unresolved', key: `column:${long}.${long}` },
            { code: 'renamed', level: 'adapted', to: 'n'.repeat(64) }
         ]);
         const solved = convert(source, 'mysql', {}, { solutions: { [`table:${long}`]: 'orders', [`column:${long}.${long}`]: 'n'.repeat(90) } });
         expect(solved.tables[0].name).toBe('orders');
         expect(solved.differences.filter(({ level }) => level === 'unresolved')).toHaveLength(1);
      });

      it('that differ only in their case are asked where they are the same', () => {
         const pgInt = int('id', { type: 'INTEGER' });
         const source = schema('pg', table('pg', 'Users', [pgInt]), table('pg', 'users', [pgInt]));
         expect(convert(source, 'firebird').differences).toEqual([]);
         expect(convert(source, 'mysql').differences).toMatchObject([{ code: 'nameNotAllowed', name: 'users', proposal: 'users_2' }]);
      });
   });

   describe('foreign keys', () => {
      const two = (...foreigns: ModelForeign[]) => schema('mysql',
         table('mysql', 'parent', [int('id', { unsigned: true })], { indexes: [primary('id')] }),
         table('mysql', 'child', [int('id'), int('parent_id', { nullable: true })], { indexes: [primary('id')], foreigns })
      );

      it('join columns with the same type', () => {
         const { tables, differences } = convert(two(foreign('fk', ['parent_id'], 'parent', ['id'], { onDelete: 'CASCADE', onUpdate: 'RESTRICT' })), 'pg');
         expect(tables[1].columns[1].type).toBe('BIGINT');
         expect(tables[1].foreigns).toEqual([{ name: 'fk', columns: ['parent_id'], refTable: 'parent', refColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'CASCADE' }]);
         expect(differences.map(({ code, column }) => `${code} ${column}`)).toEqual(['typeAdapted id', 'typeAdapted parent_id']);
      });

      it('are left out with their table, or where the types can not be the same', () => {
         const { tables, differences } = convert(two(foreign('a', ['parent_id'], 'missing', ['id']), foreign('b', ['parent_id'], 'child', ['parent_id'])), 'pg');
         expect(tables[1].foreigns).toEqual([]);
         expect(differences.filter(({ level }) => level === 'excluded').map(({ code, name }) => [code, name])).toEqual([['foreignKeyOutside', 'a'], ['foreignKeyTypes', 'b']]);
      });

      it('lose the second way of a cascade in SQL Server', () => {
         const cascade = { onDelete: 'CASCADE' };
         const source = schema('mysql',
            table('mysql', 'a', [int()], { indexes: [primary('id')] }),
            table('mysql', 'b', [int()], { indexes: [primary('id')], foreigns: [foreign('b_a', ['id'], 'a', ['id'], cascade)] }),
            table('mysql', 'c', [int(), int('x')], { indexes: [primary('id')], foreigns: [foreign('c_a', ['id'], 'a', ['id'], cascade), foreign('c_b', ['x'], 'b', ['id'], cascade)] }),
            table('mysql', 'd', [int(), int('up')], { indexes: [primary('id')], foreigns: [foreign('d_d', ['up'], 'd', ['id'], cascade)] })
         );
         const { tables, differences } = convert(source, 'mssql');
         expect(tables.flatMap(({ foreigns }) => foreigns.map(({ name, onDelete }) => `${name} ${onDelete}`))).toEqual(['b_a CASCADE', 'c_a CASCADE', 'c_b NO ACTION', 'd_d NO ACTION']);
         expect(differences.map(({ code, name }) => `${code} ${name}`)).toEqual(['foreignKeyAction c_b', 'foreignKeyAction d_d']);
         expect(convert(source, 'pg').differences).toEqual([]);
      });

      it('decide the order of the tables in DuckDB, without a cycle', () => {
         const make = (name: string, ref: string) => table('mysql', name, [int(), int('ref')], { indexes: [primary('id')], foreigns: [foreign(`${name}_${ref}`, ['ref'], ref, ['id'])] });
         const { tables, differences } = convert(schema('mysql', make('a', 'b'), make('b', 'c'), make('c', 'a')), 'duckdb');
         expect(tables.map(({ name, foreigns }) => [name, foreigns.length])).toEqual([['c', 0], ['b', 1], ['a', 1]]);
         expect(differences).toEqual([{ code: 'foreignKeyCycle', level: 'excluded', table: 'c', name: 'c_a', to: 'a' }]);
      });
   });

   it('follows the types chosen by the user', () => {
      const source = schema('mysql', table('mysql', 't', [varchar('name', 50), { name: 'flag', type: 'TINYINT', numLength: 1 }]));
      const { tables } = convert(source, 'pg', {}, { types: { t: { name: 'TEXT', flag: 'SMALLINT' } } });
      expect(tables[0].columns).toMatchObject([{ type: 'TEXT', kind: 'text' }, { type: 'SMALLINT', kind: 'integer' }]);
   });

   it('stores the longest texts apart when a row has no place', () => {
      const source = schema('mssql', table('mssql', 't', Array.from({ length: 5 }, (_, i) => ({ name: `c${i}`, type: 'NVARCHAR', charLength: i ? 1000 : 4000 }) as SourceField).concat([
         { name: 'd', type: 'NVARCHAR', charLength: 1000 }, { name: 'e', type: 'NVARCHAR', charLength: 1000 }, { name: 'f', type: 'NVARCHAR', charLength: 1000 }
      ])));
      const { tables } = convert(schema('mssql', { ...source.tables[0], columns: [...source.tables[0].columns, ...source.tables[0].columns.map(column => ({ ...column, name: `${column.name}_2` }))] }), 'firebird');
      const types = tables[0].columns.map(({ type }) => type);
      expect(types.filter(type => type === 'BLOB SUB_TYPE TEXT')).toHaveLength(2);
      expect(types[0]).toBe('BLOB SUB_TYPE TEXT');
   });
});
