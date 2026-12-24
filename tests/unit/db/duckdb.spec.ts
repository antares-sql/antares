/** Pure parts of the DuckDB engine: parsers of the catalog, values and literals */
import { describe, expect, it } from 'vitest';

import { outsideRead, parseCollations, parseColumnType, parseGeneratedExpression, parseIndexExpression, parseTriggerBody, parseViewSelect, uniqueConstraintNames, unwrapParentheses } from '../../../src/main/libs/db/engines/duckdb/DuckDBParsers';
import { convertValue, shortestFloat, TypeId, valueLiteral } from '../../../src/main/libs/db/engines/duckdb/DuckDBValues';

describe('DuckDB parsers', () => {
   it('reads the query of a view', () => {
      expect(parseViewSelect('CREATE VIEW main."my view" AS SELECT 1 AS a;', 'my view')).toBe('SELECT 1 AS a');
   });

   it('reads the body of a trigger from FOR EACH', () => {
      expect(parseTriggerBody('CREATE TRIGGER "tr" AFTER INSERT ON main.t FOR EACH STATEMENT UPDATE a SET b = 1;'))
         .toBe('FOR EACH STATEMENT UPDATE a SET b = 1');
   });

   it('splits only the precision of decimals from the type', () => {
      expect(parseColumnType('DECIMAL(10,3)')).toEqual({ type: 'DECIMAL', precision: 10, scale: 3 });
      expect(parseColumnType('STRUCT(a DECIMAL(10,3))')).toEqual({ type: 'STRUCT(a DECIMAL(10,3))', precision: null, scale: null });
   });

   it('removes only the parentheses around the whole expression', () => {
      expect(unwrapParentheses('((a) + (b))')).toBe('(a) + (b)');
      expect(unwrapParentheses('(a) + (b)')).toBe('(a) + (b)');
      expect(unwrapParentheses('(a = \')\')')).toBe('a = \')\'');
   });

   it('removes the cast DuckDB adds to generated columns, not the ones of the user', () => {
      expect(parseGeneratedExpression('CAST((a * 2) AS INTEGER)', 'INTEGER')).toBe('a * 2');
      expect(parseGeneratedExpression('CAST((a * 1.5) AS DECIMAL(10, 2))', 'DECIMAL(10,2)')).toBe('a * 1.5');
      expect(parseGeneratedExpression('CAST(CAST(a AS BIGINT) AS INTEGER)', 'INTEGER')).toBe('CAST(a AS BIGINT)');
      expect(parseGeneratedExpression('CAST(a AS INTEGER) + CAST(b AS INTEGER)', 'INTEGER')).toBe('CAST(a AS INTEGER) + CAST(b AS INTEGER)');
   });

   it('unquotes index columns and keeps expressions', () => {
      expect(parseIndexExpression('"my ""col"""')).toBe('my "col"');
      expect(parseIndexExpression('(lower(t))')).toBe('lower(t)');
   });

   it('reads the collations of the columns, not the ones in texts and checks', () => {
      const sql = 'CREATE TABLE "my s"."t ("(a VARCHAR COLLATE nocase DEFAULT(\'x, b VARCHAR COLLATE de\'), "b ""q,(" VARCHAR COLLATE nocase.noaccent, d DECIMAL(10,2), e VARCHAR, CHECK((e != \'VARCHAR COLLATE de\')), PRIMARY KEY(a));';
      expect([...parseCollations(sql)]).toEqual([['a', 'nocase'], ['b "q,(', 'nocase.noaccent']]);
      expect(parseCollations('').size).toBe(0);
   });

   it('makes generated constraint names unique', () => {
      expect(uniqueConstraintNames(['t_a_check', 't_a_check', 't_b_check'])).toEqual(['t_a_check', 't_a_check_2', 't_b_check']);
   });
});

describe('DuckDB values', () => {
   it('keeps integers exact', () => {
      expect(convertValue(42n, 5)).toBe(42);
      expect(convertValue(9223372036854775807n, 5)).toBe('9223372036854775807');
   });

   it('shows floats as they were written', () => {
      expect(shortestFloat(Math.fround(1.1))).toBe(1.1);
      expect(convertValue(NaN, TypeId.DOUBLE)).toBe('NaN');
   });

   it('reads infinite dates', () => {
      expect(convertValue({ days: 2147483647, toString: () => '5881580-07-11' } as never, 13)).toBe('infinity');
      expect(valueLiteral({ days: -2147483647, toString: () => '' } as never)).toBe('\'-infinity\'');
      // An interval with as many days is not a date
      expect(convertValue({ months: 0, days: 2147483647, micros: 0n, toString: () => '2147483647 days' } as never, 15)).toBe('2147483647 days');
   });

   it('shows nested values in the text form DuckDB reads back', () => {
      expect(convertValue({ items: ['it\'s', 'a\\b', null, 1] } as never, TypeId.LIST)).toBe('[\'it\\\'s\', \'a\\\\b\', NULL, 1]');
      expect(convertValue({ entries: { 'b c': { items: ['x'] } } } as never, TypeId.STRUCT)).toBe('{\'b c\': [\'x\']}');
      expect(convertValue({ entries: [{ key: 'k', value: 2n }] } as never, TypeId.MAP)).toBe('{\'k\'=2}');
   });

   it('writes nested values as constructors', () => {
      expect(valueLiteral({ items: ['it\'s', null, 1] } as never)).toBe('[\'it\'\'s\', NULL, 1]');
      expect(valueLiteral({ entries: { 'a b': true } } as never)).toBe('{\'a b\': TRUE}');
      expect(valueLiteral({ entries: [{ key: 'k', value: 2n }] } as never)).toBe('MAP {\'k\': 2}');
      expect(valueLiteral({ bytes: Uint8Array.from([0, 255]) } as never)).toBe('X\'00FF\'');
   });

   it('writes the type of the nested numbers that are not whole', () => {
      expect(valueLiteral(1.5)).toBe('\'1.5\'');
      expect(valueLiteral(-0)).toBe('\'-0\'');
      expect(valueLiteral({ items: [1.5, 2, NaN] } as never)).toBe('[\'1.5\'::DOUBLE, 2, \'NaN\'::DOUBLE]');
      expect(valueLiteral({ entries: { x: { items: [0.5] } } } as never)).toBe('{\'x\': [\'0.5\'::DOUBLE]}');
      expect(valueLiteral({ entries: [{ key: 1.5, value: -0.5 }] } as never)).toBe('MAP {\'1.5\'::DOUBLE: \'-0.5\'::DOUBLE}');
      expect(valueLiteral({ items: [2n ** 128n - 1n, 1n] } as never)).toBe('[\'340282366920938463463374607431768211455\'::UHUGEINT, 1]');
   });
});

describe('DuckDB reads outside the database while planning', () => {
   const query = (fromTable: object) => ({ error: false, statements: [{ node: { type: 'SELECT_NODE', from_table: fromTable, cte_map: { map: [] as unknown[] } } }] });
   const table = (schema: string, name: string) => ({ type: 'BASE_TABLE', schema_name: schema, catalog_name: '', table_name: name });
   const fn = (name: string) => ({ type: 'TABLE_FUNCTION', function: { function_name: name } });

   it('tables, schema-qualified ones and range read nothing outside', () => {
      expect(outsideRead(query(table('', 'orders')))).toBeNull();
      expect(outsideRead(query(table('shop', 'orders.v2')))).toBeNull();
      expect(outsideRead(query({ type: 'JOIN', left: table('', 'orders'), right: fn('range') }))).toBeNull();
   });

   it('file names in FROM, file functions anywhere and statements that are not queries do', () => {
      expect(outsideRead(query(table('', 'data.parquet')))).toMatch(/file name/);
      expect(outsideRead(query(table('', 'C:\\data')))).toMatch(/file name/);
      expect(outsideRead(query({ type: 'JOIN', left: table('', 'orders'), right: { type: 'SUBQUERY', subquery: { node: { from_table: fn('read_csv') } } } }))).toMatch(/read_csv/);
      expect(outsideRead({ error: true, error_message: 'Only SELECT statements can be serialized to json!' })).toMatch(/Only SELECT/);
   });
});
