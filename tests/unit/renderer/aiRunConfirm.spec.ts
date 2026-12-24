import { describe, expect, it } from 'vitest';

import { summarizeStatements } from '../../../src/common/libs/sqlStatementSummary';
import { isConfirmed, requiredConfirmation } from '../../../src/renderer/libs/ai/runConfirm';

const need = (sql: string) => requiredConfirmation(summarizeStatements(sql, 'pg'));

describe('AI run confirmation', () => {
   it('safe select needs a click', () => {
      expect(need('SELECT 1')).toEqual({ kind: 'click', names: [] });
   });

   it('drop needs the typed name', () => {
      expect(need('DROP TABLE shop.users')).toEqual({ kind: 'type', names: ['shop.users'] });
   });

   it('update without where needs the table name', () => {
      expect(need('UPDATE actor SET first_name = \'x\'')).toEqual({ kind: 'type', names: ['actor'] });
   });

   it('explain analyze of a delete without where needs the table name', () => {
      expect(need('EXPLAIN ANALYZE DELETE FROM users')).toEqual({ kind: 'type', names: ['users'] });
   });

   it('several destructive statements need every name once', () => {
      expect(need('DROP TABLE a; TRUNCATE b; DELETE FROM a')).toEqual({ kind: 'type', names: ['a', 'b'] });
   });

   it('destructive statement without a readable name needs the statement keyword', () => {
      expect(requiredConfirmation([{ sql: 'x', kind: 'drop', destructive: true, noWhere: false, object: null, objectType: 'table' }]))
         .toEqual({ kind: 'type', names: ['DROP'] });
   });

   it('typed names must all match exactly', () => {
      expect(isConfirmed({ kind: 'type', names: ['a', 'b'] }, { a: 'a', b: 'b' })).toBe(true);
      expect(isConfirmed({ kind: 'type', names: ['a', 'b'] }, { a: 'a', b: 'B' })).toBe(false);
      expect(isConfirmed({ kind: 'click', names: [] }, {})).toBe(true);
   });
});
