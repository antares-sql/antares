import { UserTypeDetails } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { userTypeProblems } from '@/libs/userTypeProblems';

const type = (details: Partial<UserTypeDetails>): UserTypeDetails => ({
   schema: 'public', name: 't', kind: 'enum', comment: '', values: [], attributes: [], baseType: '', notNull: false, default: '', checks: [], ...details
});
const none = { name: false, baseType: false, empty: [] as number[], repeated: [] as number[] };

describe('userTypeProblems', () => {
   it('accepts complete types, also without items', () => {
      expect(userTypeProblems(type({}))).toEqual(none);
      expect(userTypeProblems(type({ kind: 'range', baseType: 'INTEGER' }))).toEqual(none);
      expect(userTypeProblems(type({ kind: 'domain', baseType: 'TEXT', checks: [{ name: '', clause: 'a' }, { name: '', clause: 'b' }] }))).toEqual(none);
   });

   it('asks for the name, and for the base type of domains and ranges only', () => {
      expect(userTypeProblems(type({ name: ' ' }))).toEqual({ ...none, name: true });
      expect(userTypeProblems(type({ kind: 'domain' })).baseType).toBe(true);
      expect(userTypeProblems(type({ kind: 'range' })).baseType).toBe(true);
      expect(userTypeProblems(type({ kind: 'composite' })).baseType).toBe(false);
   });

   it('finds empty and repeated items', () => {
      expect(userTypeProblems(type({ values: [{ name: 'a' }, { name: '' }, { name: 'A' }, { name: 'a' }, { name: ' ' }, { name: '' }] })))
         .toEqual({ ...none, empty: [1, 5], repeated: [3] });
      expect(userTypeProblems(type({ kind: 'composite', attributes: [{ name: ' ', type: 'text' }, { name: 'x', type: 'text' }] })).empty).toEqual([0]);
      expect(userTypeProblems(type({ kind: 'domain', baseType: 'TEXT', checks: [{ name: 'c', clause: ' ' }, { name: 'c', clause: 'x' }] })))
         .toEqual({ ...none, empty: [0], repeated: [1] });
   });
});
