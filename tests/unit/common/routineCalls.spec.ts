import customizations from 'common/customizations';
import { buildFunctionCall, buildProcedureCall, buildProcedureRun, buildRoutineArguments, callParameters, formatRoutineArgument, isAskedParameter } from 'common/libs/routineCalls';
import { describe, expect, it } from 'vitest';

describe('routine calls', () => {
   it.each([
      ['mysql', 'CALL `p`(1,\'a\')', 'SELECT `f` (1,\'a\')'],
      ['maria', 'CALL `p`(1,\'a\')', 'SELECT `f` (1,\'a\')'],
      ['firebird', 'EXECUTE PROCEDURE "p"(1,\'a\')', 'SELECT `f` (1,\'a\')'],
      ['sqlite', 'CALL `p`(1,\'a\')', 'SELECT `f` (1,\'a\')']
   ] as const)('%s', (client, procedure, func) => {
      expect(buildProcedureCall(client, 'p', ['1', '\'a\''])).toBe(procedure);
      expect(buildFunctionCall(client, 'f', ['1', '\'a\''])).toBe(func);
   });

   it('qualifies PostgreSQL routines, also with uppercase letters or out of the search_path', () => {
      expect(buildProcedureCall('pg', 'myProc', ['1', '\'a\''], 'Sales')).toBe('CALL "Sales"."myProc"(1,\'a\')');
      expect(buildFunctionCall('pg', 'f', ['1'], 'public')).toBe('SELECT "public"."f"(1)');
   });

   it('qualifies SQL Server routines with their schema', () => {
      expect(buildProcedureCall('mssql', 'p', ['1', '\'a\''], 'dbo')).toBe('EXEC [dbo].[p] 1,\'a\'');
      expect(buildFunctionCall('mssql', 'f', ['1'], 'Sales')).toBe('SELECT [Sales].[f](1)');
   });

   it('keeps "$" in names (valid in PostgreSQL identifiers)', () => {
      expect(buildFunctionCall('pg', 'calc$total', ['1'], 's')).toBe('SELECT "s"."calc$total"(1)');
      expect(buildProcedureCall('pg', 'p$&', [], 's')).toBe('CALL "s"."p$&"()');
   });
});

describe('functions that return a table', () => {
   it('are read like tables where the engine wants it', () => {
      expect(buildFunctionCall('mssql', 'f', ['1'], 'dbo', true)).toBe('SELECT * FROM [dbo].[f](1)');
      expect(buildFunctionCall('duckdb', 'f', ['1'], 'main', true)).toBe('SELECT * FROM "main"."f"(1)');
      expect(buildFunctionCall('pg', 'f', ['1'], 'public', true)).toBe('SELECT "public"."f"(1)');
   });
});

describe('buildProcedureCall without arguments', () => {
   it('has no parentheses in Firebird, that refuses empty ones', () => {
      expect(buildProcedureCall('firebird', 'p')).toBe('EXECUTE PROCEDURE "p"');
      expect(buildProcedureCall('firebird', 'p', ['1', '2'])).toBe('EXECUTE PROCEDURE "p"(1,2)');
      expect(buildProcedureCall('pg', 'p', [], 's')).toBe('CALL "s"."p"()');
   });
});

describe('buildRoutineArguments', () => {
   const params = [{ name: 'a', type: null as string }, { name: 'b', type: 'VARCHAR', default: '\'x\'' }, { name: 'c d', type: 'INTEGER', default: '3' }];

   it('leaves out the last arguments not given', () => {
      expect(buildRoutineArguments('duckdb', params, ['1'])).toEqual(['1']);
      expect(buildRoutineArguments('duckdb', params, [])).toEqual([]);
      expect(buildRoutineArguments('duckdb', params, ['one', '', ''])).toEqual(['\'one\'']);
   });

   it('writes the types, and the values left out, where other routines have the same name', () => {
      const typed = [{ name: 'a', type: 'TEXT', cast: 'text' }, { name: 'b', type: 'INTEGER', default: '1', cast: 'integer' }];
      expect(buildRoutineArguments('pg', typed, ['5', '2'])).toEqual(['\'5\'::text', '2::integer']);
      expect(buildRoutineArguments('pg', typed, ['5'])).toEqual(['\'5\'::text', '(1)::integer']);
      expect(buildRoutineArguments('pg', typed, [])).toEqual(['NULL::text', '(1)::integer']);
   });

   it('passes the values of a VARIADIC parameter together', () => {
      const variadic = [{ name: 'a', type: 'INTEGER', default: '1' }, { name: 'rest', type: 'INTEGER[]', context: 'VARIADIC' }];
      expect(buildRoutineArguments('pg', variadic, ['5', '{1,2}'])).toEqual(['5', 'VARIADIC \'{1,2}\'']);
      expect(buildRoutineArguments('pg', variadic, ['', '{1,2}'])).toEqual(['VARIADIC rest := \'{1,2}\'']);
   });

   it('passes by name the ones after a default left out', () => {
      expect(buildRoutineArguments('duckdb', params, ['1', undefined, '7'])).toEqual(['1', '"c d" := 7']);
   });

   it('writes the default of the left out ones where arguments have no name', () => {
      const withDefaults = [{ name: 'A', type: 'INTEGER', default: '1' }, { name: 'B', type: 'TIMESTAMP', default: 'CURRENT_TIMESTAMP' }, { name: 'C', type: 'INTEGER', default: '3' }];
      expect(buildRoutineArguments('firebird', withDefaults, ['', undefined, '7'])).toEqual(['1', 'CURRENT_TIMESTAMP', '7']);
      expect(buildRoutineArguments('firebird', withDefaults, ['5', '', ''])).toEqual(['5']);
   });

   it('writes DEFAULT in SQL Server, whose functions want all the arguments', () => {
      const withDefaults = [{ name: 'a', type: 'INT', default: '1' }, { name: 'b', type: 'INT' }, { name: 'c', type: 'NVARCHAR', default: 'abc' }];
      expect(buildRoutineArguments('mssql', withDefaults, ['', '2', undefined])).toEqual(['DEFAULT', '2', 'DEFAULT']);
      expect(buildRoutineArguments('mssql', withDefaults.slice(0, 2), [undefined, undefined])).toEqual(['DEFAULT']);
   });

   it('quotes the names with uppercase letters, that PostgreSQL would make lowercase', () => {
      const withDefaults = [{ name: 'a', type: 'INTEGER', default: '1' }, { name: 'maxRows', type: 'INTEGER', default: '2' }];
      expect(buildRoutineArguments('pg', withDefaults, [undefined, '7'])).toEqual(['"maxRows" := 7']);
   });

   it('keeps the position of the others when one without a default is missing', () => {
      expect(buildRoutineArguments('pg', [{ name: 'a', type: 'INTEGER' }, { name: 'b', type: 'INTEGER' }], [undefined, '2'])).toEqual(['NULL', '2']);
   });
});

describe('output parameters', () => {
   const params = [
      { name: 'a', type: 'INTEGER', context: 'IN' },
      { name: 'b', type: 'TEXT', context: 'INOUT' },
      { name: 'c', type: 'INTEGER', context: 'OUT' }
   ];
   const names = (list: { name: string }[]) => list.map(({ name }) => name).join();

   it('PostgreSQL wants a value for INOUT, and a placeholder for OUT in the procedures', () => {
      expect(names(callParameters('pg', params, true))).toBe('a,b,c');
      expect(names(callParameters('pg', params, false))).toBe('a,b');
      expect(names(callParameters('pg', params, true).filter(param => isAskedParameter('pg', param)))).toBe('a,b');
      expect(buildRoutineArguments('pg', params, ['1', 'x'])).toEqual(['1', '\'x\'', 'NULL']);
      expect(buildRoutineArguments('pg', params, ['1'])).toEqual(['1', 'NULL', 'NULL']);
      expect(buildRoutineArguments('pg', params.map(param => ({ ...param, cast: 'text' })), ['1'])).toEqual(['1::text', 'NULL::text', 'NULL::text']);
   });

   it('an INOUT with a default can be left out', () => {
      const withDefault = [params[0], { ...params[1], default: '\'x\'' }];
      expect(buildRoutineArguments('pg', withDefault, ['1'])).toEqual(['1']);
   });

   it('MySQL wants variables of the session', () => {
      expect(names(callParameters('mysql', params, true).filter(param => isAskedParameter('mysql', param)))).toBe('a,b');
      expect(buildProcedureRun('mysql', 'p', params, ['1', 'x'])).toBe('SET @b = \'x\';\nCALL `p`(1,@b,@c);\nSELECT @b AS `b`, @c AS `c`;');
      expect(buildProcedureRun('maria', 'p', [{ ...params[2], name: 'a`b c' }], [])).toBe('CALL `p`(@`a``b c`);\nSELECT @`a``b c` AS `a``b c`;');
      expect(buildProcedureRun('mysql', 'p', params.slice(0, 1), ['1'])).toBe('CALL `p`(1)');
   });

   it('SQL Server wants variables with their type, and each one can have a value', () => {
      const typed = [params[0], { name: 'b', type: 'NVARCHAR', length: 9, context: 'OUT', default: 'abc' }, { name: 'c', type: 'CODE', length: '', declared: { type: 'CODE', length: '', sql: 'dbo.code' }, context: 'OUT' }];
      expect(names(typed.filter(param => isAskedParameter('mssql', param)))).toBe('a,b,c');
      expect(buildProcedureRun('mssql', 'p', typed, ['1', undefined, 'x'], 's'))
         .toBe('DECLARE @b NVARCHAR(9) = N\'abc\', @c dbo.code = N\'x\';\nEXEC [s].[p] 1,@b OUTPUT,@c OUTPUT;\nSELECT @b AS [b], @c AS [c];');
   });

   it('Firebird returns them by itself', () => {
      expect(names(callParameters('firebird', params, true))).toBe('a');
   });
});

describe('formatRoutineArgument', () => {
   it('keeps numbers raw', () => {
      expect(formatRoutineArgument('pg', 'INTEGER', '42')).toBe('42');
   });

   it('quotes strings as string literals of the engine', () => {
      expect(formatRoutineArgument('pg', 'TEXT', 'it\'s')).toBe('\'it\'\'s\'');
      expect(formatRoutineArgument('mysql', 'VARCHAR', 'it\'s')).toBe('\'it\\\'s\'');
      // Firebird/SQLite: double quotes would be an identifier
      expect(formatRoutineArgument('firebird', 'VARCHAR', 'a')).toBe('\'a\'');
   });
});

describe('editor customizations', () => {
   it.each([
      ['mysql', 'mysql', 'mysql', false],
      ['maria', 'mariadb', 'mariadb', false],
      ['pg', 'postgresql', 'postgresql', true],
      ['sqlite', 'sqlite', 'sql', false],
      ['firebird', 'firebird', 'sql', false]
   ] as const)('%s', (client, sqlDialect, formatterLanguage, connectionString) => {
      expect(customizations[client]).toMatchObject({ sqlDialect, formatterLanguage, connectionString });
   });

   it('MariaDB inherits everything else from MySQL, but its types, versions, date defaults and real timings of the plans', () => {
      expect({ ...customizations.maria, sqlDialect: null, formatterLanguage: null, connectionIcon: null, versionOverrides: null, dataTypes: null, minSupportedVersion: null, currentDefaults: null, explainAnalyze: null })
         .toEqual({ ...customizations.mysql, sqlDialect: null, formatterLanguage: null, connectionIcon: null, versionOverrides: null, dataTypes: null, minSupportedVersion: null, currentDefaults: null, explainAnalyze: null });
   });
});
