import { describe, expect, it } from 'vitest';

import { locateError } from '../../../src/main/libs/db/core/errorLocation';
import { firebirdErrorHints } from '../../../src/main/libs/db/engines/firebird/FirebirdParsers';
import { mysqlErrorHints } from '../../../src/main/libs/db/engines/mysql/MySQLParsers';
import { pgErrorHints } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLParsers';
import { sqliteErrorHints } from '../../../src/main/libs/db/engines/sqlite/SQLiteParsers';
import { sqlServerErrorHints } from '../../../src/main/libs/db/engines/sqlserver/SQLServerParsers';

const marked = (statement: string, range: { from: number; to: number } | null) =>
   range ? statement.slice(range.from, range.to) : null;

describe('locateError', () => {
   const statement = 'SELECT\n  1 AS a,\n  nope_col\nFROM flim';

   it('marks the word at an offset', () => {
      expect(marked(statement, locateError(statement, { offset: 19 }, 'pg'))).toBe('nope_col');
   });

   it('marks a quoted identifier at an offset whole', () => {
      const quoted = 'SELECT "nope col" FROM flim';
      expect(marked(quoted, locateError(quoted, { offset: 7 }, 'pg'))).toBe('"nope col"');
   });

   it('marks a single character that is not a word', () => {
      const text = 'SELECT 1,, 2';
      expect(marked(text, locateError(text, { offset: 9 }, 'pg'))).toBe(',');
   });

   it('marks the word at a line and column (from 1)', () => {
      expect(marked(statement, locateError(statement, { line: 3, column: 3 }, 'firebird'))).toBe('nope_col');
   });

   it('looks for a name on the given line, else marks the whole line without its indentation', () => {
      expect(marked(statement, locateError(statement, { line: 3, token: 'NOPE_COL' }, 'mssql'))).toBe('nope_col');
      expect(marked(statement, locateError(statement, { line: 3, token: 'other' }, 'mssql'))).toBe('nope_col');
      expect(marked(statement, locateError(statement, { line: 4 }, 'mssql'))).toBe('FROM flim');
   });

   it('looks for a name in the code only, not in strings or comments, as a whole word', () => {
      const text = 'SELECT \'flim\' AS flimsy -- flim\nFROM flim';
      const range = locateError(text, { token: 'flim' }, 'mysql');
      expect(range).toEqual({ from: 37, to: 41 });
   });

   it('finds a name inside a quoted identifier', () => {
      const text = 'SELECT * FROM `it_missing_table`';
      expect(marked(text, locateError(text, { token: 'it_missing_table' }, 'mysql'))).toBe('it_missing_table');
   });

   it('finds the text following the error on its line (MySQL near), marking its first word', () => {
      const text = 'SELECT x FROMM x\nFROMM x';
      expect(locateError(text, { line: 2, near: 'x' }, 'mysql')).toEqual({ from: 23, to: 24 });
      // Near text over more lines: its first line is enough
      expect(locateError(text, { line: 1, near: 'FROMM x\nFROMM x' }, 'mysql')).toEqual({ from: 9, to: 14 });
   });

   it('points at the end of the statement when the error is there', () => {
      const text = 'SELECT 1 FROM;';
      expect(locateError(text, { line: 1, near: '' }, 'mysql')).toEqual({ from: 13, to: 13 });
   });

   it('gives up without hints or when they do not fit the statement', () => {
      expect(locateError(statement, null, 'pg')).toBeNull();
      expect(locateError(statement, { offset: 999 }, 'pg')).toBeNull();
      expect(locateError(statement, { line: 9 }, 'mssql')).toBeNull();
      expect(locateError(statement, { token: 'missing' }, 'sqlite')).toBeNull();
   });
});

describe('error hints of the engines', () => {
   it('PostgreSQL: the position, from 1', () => {
      expect(pgErrorHints({ position: '20', message: 'column "nope_col" does not exist' })).toEqual({ offset: 19 });
      expect(pgErrorHints(new Error('connection lost'))).toBeNull();
   });

   it('MySQL and MariaDB: line and text of syntax errors, names of missing objects', () => {
      expect(mysqlErrorHints({ code: 'ER_PARSE_ERROR', message: 'You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near \'x\' at line 2' }))
         .toEqual({ line: 2, near: 'x' });
      expect(mysqlErrorHints({ message: 'Unknown column \'nope_col\' in \'field list\'' })).toEqual({ token: 'nope_col' });
      expect(mysqlErrorHints({ message: 'Unknown column \'f.nope_col\' in \'SELECT\'' })).toEqual({ token: 'nope_col' });
      expect(mysqlErrorHints({ message: 'Table \'antares_test.it_missing_table\' doesn\'t exist' })).toEqual({ token: 'it_missing_table' });
      expect(mysqlErrorHints({ message: 'FUNCTION antares_test.nope does not exist' })).toEqual({ token: 'nope' });
      expect(mysqlErrorHints({ message: 'Lock wait timeout exceeded' })).toBeNull();
   });

   it('SQLite: the token of syntax errors, names of missing objects', () => {
      expect(sqliteErrorHints(new Error('near "x": syntax error'))).toEqual({ token: 'x' });
      expect(sqliteErrorHints(new Error('no such column: f.nope_col'))).toEqual({ token: 'nope_col' });
      expect(sqliteErrorHints(new Error('no such table: it_missing_table'))).toEqual({ token: 'it_missing_table' });
      expect(sqliteErrorHints(new Error('no such function: nope'))).toEqual({ token: 'nope' });
      expect(sqliteErrorHints(new Error('database is locked'))).toBeNull();
   });

   it('Firebird: line and column in the message', () => {
      expect(firebirdErrorHints(new Error('Dynamic SQL Error, SQL error code = -206, Column unknown, NOPE_COL, At line 3, column 3'))).toEqual({ line: 3, column: 3 });
      expect(firebirdErrorHints(new Error('Dynamic SQL Error, SQL error code = -104, Token unknown - line 2, column 7, x'))).toEqual({ line: 2, column: 7 });
      expect(firebirdErrorHints(new Error('lock conflict on no wait transaction'))).toBeNull();
   });

   it('SQL Server: the line of the batch, with the quoted name when there is one', () => {
      expect(sqlServerErrorHints({ lineNumber: 3, procName: '', message: 'Invalid column name \'nope_col\'.' })).toEqual({ line: 3, token: 'nope_col' });
      expect(sqlServerErrorHints({ lineNumber: 2, procName: '', message: 'Incorrect syntax near \'x\'.' })).toEqual({ line: 2, token: 'x' });
      expect(sqlServerErrorHints({ lineNumber: 1, procName: '', message: 'Invalid object name \'dbo.it_missing_table\'.' })).toEqual({ line: 1, token: 'it_missing_table' });
      expect(sqlServerErrorHints({ lineNumber: 4, procName: '', message: 'Divide by zero error encountered.' })).toEqual({ line: 4 });
      // A line of a called procedure, not of the batch
      expect(sqlServerErrorHints({ lineNumber: 12, procName: 'usp_x', message: 'Divide by zero error encountered.' })).toBeNull();
   });
});
