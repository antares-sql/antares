import { describe, expect, it } from 'vitest';

import { endsTransaction, startsTransaction, withRollbackNote } from '../../../src/main/libs/db/core/scriptTransactions';

describe('transactions of the scripts', () => {
   it.each([
      ['pg', 'BEGIN'], ['pg', '-- a\nstart transaction'], ['mysql', 'SET autocommit=0'], ['sqlite', 'SAVEPOINT a'],
      ['mssql', 'IF 1 = 1 BEGIN TRAN'], ['mssql', 'BEGIN DISTRIBUTED TRAN'], ['mssql', 'SET IMPLICIT_TRANSACTIONS ON'],
      ['mssql', 'SET ANSI_NULLS, IMPLICIT_TRANSACTIONS ON']
   ] as const)('%s starts with %s', (client, sql) => expect(startsTransaction([sql], client)).toBe(true));

   it.each([
      ['pg', 'SELECT 1'], ['mysql', 'SET autocommit=1'], ['mssql', 'BEGIN SELECT 1 END'], ['mssql', 'SET IMPLICIT_TRANSACTIONS OFF'],
      ['mssql', 'SET NOCOUNT ON']
   ] as const)('%s doesn\'t start with %s', (client, sql) => expect(startsTransaction([sql], client)).toBe(false));

   it.each(['COMMIT', 'commit work', '/* a */ ROLLBACK', 'END', 'ROLLBACK TRANSACTION'])('ends with %s', sql => expect(endsTransaction(sql, 'pg')).toBe(true));
   it.each(['ROLLBACK TO a', 'ROLLBACK TRANSACTION TO SAVEPOINT a', 'SELECT 1'])('doesn\'t end with %s', sql => expect(endsTransaction(sql, 'pg')).toBe(false));

   it('says once that the transaction was undone', () => {
      const err = new Error('no such table');
      withRollbackNote(withRollbackNote(err));
      expect(err.message.match(/rolled back/g)).toHaveLength(1);
   });
});
