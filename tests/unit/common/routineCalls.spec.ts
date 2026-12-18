import customizations from 'common/customizations';
import { buildFunctionCall, buildProcedureCall, formatRoutineArgument } from 'common/libs/routineCalls';
import { describe, expect, it } from 'vitest';

describe('routine calls', () => {
   it.each([
      ['mysql', 'CALL p(1,\'a\')', 'SELECT `f` (1,\'a\')'],
      ['maria', 'CALL p(1,\'a\')', 'SELECT `f` (1,\'a\')'],
      ['pg', 'CALL p(1,\'a\')', 'SELECT f(1,\'a\')'],
      ['firebird', 'EXECUTE PROCEDURE "p"(1,\'a\')', 'SELECT `f` (1,\'a\')'],
      ['sqlite', 'CALL `p`(1,\'a\')', 'SELECT `f` (1,\'a\')']
   ] as const)('%s', (client, procedure, func) => {
      expect(buildProcedureCall(client, 'p', ['1', '\'a\''])).toBe(procedure);
      expect(buildFunctionCall(client, 'f', ['1', '\'a\''])).toBe(func);
   });

   it('qualifies SQL Server routines with their schema', () => {
      expect(buildProcedureCall('mssql', 'p', ['1', '\'a\''], 'dbo')).toBe('EXEC [dbo].[p] 1,\'a\'');
      expect(buildFunctionCall('mssql', 'f', ['1'], 'Sales')).toBe('SELECT [Sales].[f](1)');
   });

   it('keeps "$" in names (valid in PostgreSQL identifiers)', () => {
      expect(buildFunctionCall('pg', 'calc$total', ['1'])).toBe('SELECT calc$total(1)');
      expect(buildProcedureCall('pg', 'p$&', [])).toBe('CALL p$&()');
   });
});

describe('formatRoutineArgument', () => {
   it('keeps numbers raw', () => {
      expect(formatRoutineArgument('pg', 'INTEGER', '42')).toBe('42');
   });

   it('quotes strings as string literals of the engine', () => {
      expect(formatRoutineArgument('pg', 'TEXT', 'it\'s')).toBe('\'it\'\'s\'');
      expect(formatRoutineArgument('mysql', 'VARCHAR', 'it\'s')).toBe('"it\\\'s"');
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

   it('MariaDB inherits everything else from MySQL, but its types, versions and date defaults', () => {
      expect({ ...customizations.maria, sqlDialect: null, formatterLanguage: null, connectionIcon: null, versionOverrides: null, dataTypes: null, minSupportedVersion: null, currentDefaults: null })
         .toEqual({ ...customizations.mysql, sqlDialect: null, formatterLanguage: null, connectionIcon: null, versionOverrides: null, dataTypes: null, minSupportedVersion: null, currentDefaults: null });
   });
});
