import { DataCheck, DiffChange, DiffObject, DiffRiskReason } from 'common/interfaces/schemaDiff';
import { changeKey, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { describe, expect, it } from 'vitest';

import { checkedRisk, objectRisks, rowProblems } from '@/libs/rowChecks';

const check = (reason: DiffRiskReason, rows: number | null, more: Partial<DataCheck> = {}): DataCheck => ({ reason, rows, ...more });

describe('risk of a difference after the rows are counted', () => {
   it('is the one of before without counts', () => {
      expect(checkedRisk('mayFail', ['nulls'])).toEqual({ state: 'mayFail', parts: [{ reason: 'nulls' }] });
      expect(checkedRisk('mayFail', ['inUse'], [])).toEqual({ state: 'mayFail', parts: [{ reason: 'inUse' }] });
   });

   it('is an error where some rows stop it, without what is right', () => {
      expect(checkedRisk('mayFail', ['shorterType', 'nulls'], [check('shorterType', 0), check('nulls', 3)])).toEqual({ state: 'willFail', parts: [{ reason: 'nulls', rows: 3 }] });
      expect(checkedRisk('losesData', ['lossyConversion', 'nulls'], [check('lossyConversion', 5), check('nulls', 1)])).toEqual({
         state: 'willFail', parts: [{ reason: 'lossyConversion', rows: 5 }, { reason: 'nulls', rows: 1 }]
      });
   });

   it('is still a risk where the server accepts them, or they can\'t be counted', () => {
      expect(checkedRisk('mayFail', ['missingValues'], [check('missingValues', 3, { isTolerated: true })])).toEqual({ state: 'mayFail', parts: [{ reason: 'missingValues', rows: 3 }] });
      expect(checkedRisk('mayFail', ['duplicates'], [check('duplicates', null)])).toEqual({ state: 'mayFail', parts: [{ reason: 'duplicates', rows: null }] });
      expect(checkedRisk('mayFail', ['nulls', 'encoding'], [check('nulls', 0)])).toEqual({ state: 'mayFail', parts: [{ reason: 'encoding' }] });
   });

   it('is the loss of some rows, or of none', () => {
      expect(checkedRisk('losesData', ['dropTable'], [check('dropTable', 2)])).toEqual({ state: 'losesData', parts: [{ reason: 'dropTable', rows: 2 }] });
      expect(checkedRisk('losesData', ['lossyConversion', 'nulls'], [check('lossyConversion', 0), check('nulls', null)])).toEqual({ state: 'mayFail', parts: [{ reason: 'nulls', rows: null }] });
      expect(checkedRisk('losesData', ['dropColumn'], [check('dropColumn', 0)])).toEqual({ state: 'passed', parts: [] });
   });
});

describe('what the counts found', () => {
   const change = (kind: DiffChange['kind'], name: string, reasons: DiffRiskReason[]): DiffChange => ({ kind, status: 'create', name, properties: [], risk: reasons.length ? 'mayFail' : 'safe', reasons });
   const table = (name: string, changes: DiffChange[]): DiffObject => ({
      type: 'table', name, status: 'change', risk: changes.some(({ risk }) => risk !== 'safe') ? 'mayFail' : 'safe', reasons: [], changes, properties: []
   });
   const orders = table('orders', [change('column', 'a', ['missingValues']), change('index', 'uq', ['duplicates']), change('column', 'free', [])]);
   const users = table('users', [change('check', 'ck', ['invalidRows'])]);
   const objects = [orders, users, table('safe', [change('column', 'x', [])])];
   const key = (object: DiffObject, index: number) => changeKey(objectKey(object), object.changes[index]);
   const checks = { [key(orders, 0)]: [check('missingValues', 4)], [key(orders, 1)]: [check('duplicates', null)], [key(users, 0)]: [check('invalidRows', 0)] };

   it('is the worst for each object', () => {
      expect(Object.fromEntries(objectRisks(objects, checks))).toEqual({ [objectKey(orders)]: 'willFail', [objectKey(users)]: 'passed' });
      // The rows have a value for it now
      expect(objectRisks(objects, checks, new Set([key(orders, 0)])).get(objectKey(orders))).toBe('mayFail');
      expect(Object.fromEntries(objectRisks(objects, null))).toEqual({ [objectKey(orders)]: 'mayFail', [objectKey(users)]: 'mayFail' });
   });

   it('is a list of what stops the script, and of what is not known', () => {
      const found = rowProblems(objects, checks);
      expect(found.map(({ label, state, parts }) => [label, state, parts])).toEqual([
         ['orders.a', 'willFail', [{ reason: 'missingValues', rows: 4 }]], ['orders.uq', 'mayFail', [{ reason: 'duplicates', rows: null }]]
      ]);
      expect(found[0].objectKey).toBe(objectKey(orders));
      expect(rowProblems(objects, checks, new Set([key(orders, 0)])).map(({ label }) => label)).toEqual(['orders.uq']);
   });
});
