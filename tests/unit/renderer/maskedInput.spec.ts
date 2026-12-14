import { describe, expect, it } from 'vitest';

import { maskDelete, MaskEdit, maskInsert, maskStep } from '../../../src/renderer/libs/maskedInput';

const DT = '####-##-## ##:##:##';
const DT6Z = '####-##-## ##:##:##.######X##';
const D = '####-##-##';

const apply = (value: string, edit: MaskEdit | null) => {
   if (!edit) return null;
   return { value: value.slice(0, edit.start) + edit.text + value.slice(edit.end), caret: edit.caret };
};

describe('masked input: typing', () => {
   it('overwrites the year without touching the time', () => {
      expect(apply('2024-01-05 10:20:30', maskInsert(DT, '2024-01-05 10:20:30', 3, 3, '5'))).toEqual({ value: '2025-01-05 10:20:30', caret: 4 });
   });

   it('skips the separator under the caret', () => {
      expect(apply('2024-01-05', maskInsert(D, '2024-01-05', 4, 4, '1'))).toEqual({ value: '2024-11-05', caret: 6 });
   });

   it('appends with the separators, as v-mask did', () => {
      expect(apply('2024', maskInsert(DT, '2024', 4, 4, '0'))).toEqual({ value: '2024-0', caret: 6 });
   });

   it('fills an empty field', () => {
      expect(apply('', maskInsert(D, '', 0, 0, '20240105'))).toEqual({ value: '2024-01-05', caret: 10 });
   });

   it('replaces everything when the selection reaches the end', () => {
      expect(apply('2024-01-05', maskInsert(D, '2024-01-05', 0, 10, '1999-12-31'))).toEqual({ value: '1999-12-31', caret: 10 });
   });

   it('overwrites from the start of a selection inside the value', () => {
      expect(apply('2024-01-05', maskInsert(D, '2024-01-05', 5, 7, '1'))).toEqual({ value: '2024-11-05', caret: 6 });
   });

   it('keeps digits and drops other separators of a paste', () => {
      expect(apply('', maskInsert(D, '', 0, 0, '2024/01/05'))).toEqual({ value: '2024-01-05', caret: 10 });
   });

   it('ignores letters and input past the mask', () => {
      expect(maskInsert(D, '2024-01-05', 10, 10, '7')).toBeNull();
      expect(maskInsert(D, '2024-01-05', 2, 2, 'a')).toBeNull();
   });

   it('ignores digits past a mask shorter than the value', () => {
      expect(maskInsert('##:##:##', '10:20:30.123', 12, 12, '4')).toBeNull();
   });

   it('accepts only + and - in a sign slot', () => {
      expect(apply('10:20:30', maskInsert('##:##:##X##', '10:20:30', 8, 8, '-'))).toEqual({ value: '10:20:30-', caret: 9 });
      expect(maskInsert('##:##:##X##', '10:20:30', 8, 8, '5')).toBeNull();
   });
});

describe('masked input: deleting', () => {
   it('Backspace in the middle writes 0 and does not shift', () => {
      expect(apply('2024-01-05 10:20:30', maskDelete(DT, '2024-01-05 10:20:30', 4, 4, 'backward'))).toEqual({ value: '2020-01-05 10:20:30', caret: 3 });
   });

   it('Delete in the middle writes 0 and moves right', () => {
      expect(apply('2024-11-05', maskDelete(D, '2024-11-05', 5, 5, 'forward'))).toEqual({ value: '2024-01-05', caret: 6 });
   });

   it('Backspace at the end shortens and drops trailing separators', () => {
      expect(apply('2024-0', maskDelete(DT, '2024-0', 6, 6, 'backward'))).toEqual({ value: '2024', caret: 4 });
   });

   it('deleting a selection inside writes zeros', () => {
      expect(apply('2024-01-05', maskDelete(D, '2024-01-05', 0, 4, 'backward'))).toEqual({ value: '0000-01-05', caret: 0 });
   });

   it('deleting a selection that reaches the end truncates', () => {
      expect(apply('2024-01-05', maskDelete(D, '2024-01-05', 4, 10, 'backward'))).toEqual({ value: '2024', caret: 4 });
   });

   it('does nothing at the edges', () => {
      expect(maskDelete(D, '2024-01-05', 0, 0, 'backward')).toBeNull();
      expect(maskDelete(D, '2024-01-05', 10, 10, 'forward')).toBeNull();
   });

   it('only moves the caret over digits that are already 0 (no empty undo step)', () => {
      expect(maskDelete(D, '2024-01-05', 6, 6, 'backward')).toEqual({ start: 5, end: 5, text: '', caret: 5 });
   });
});

describe('masked input: arrow keys', () => {
   it.each([
      [DT, '2024-12-05 10:20:30', 6, 1, '2024-01-05 10:20:30'], // month wraps, year unchanged
      [DT, '2024-01-05 00:20:30', 12, -1, '2024-01-05 23:20:30'], // hours wrap
      [DT, '2024-01-31 10:20:30', 9, 1, '2024-01-01 10:20:30'], // day wraps at 31
      [DT, '2024-01-05 10:59:30', 15, 1, '2024-01-05 10:00:30'],
      [DT, '0000-01-05 10:20:30', 2, -1, '9999-01-05 10:20:30'],
      [DT, '2024-01-05 10:20:30', 4, 1, '2025-01-05 10:20:30'], // caret right after the year
      ['##:##:##', '23:20:30', 0, 1, '00:20:30'], // time: hours at the start
      [DT6Z, '2024-01-05 10:20:30.999999+01', 22, 1, '2024-01-05 10:20:30.000000+01'],
      [DT6Z, '2024-01-05 10:20:30.000000+01', 26, 1, '2024-01-05 10:20:30.000000-01'],
      [DT6Z, '2024-01-05 10:20:30.000000+14', 28, 1, '2024-01-05 10:20:30.000000+00']
   ])('maskStep(%s, %s, caret %i, %i)', (mask, value, caret, delta, expected) => {
      expect(apply(value, maskStep(mask, value, caret, delta as 1 | -1))).toEqual({ value: expected, caret });
   });

   it('does not step a part not typed yet', () => {
      expect(maskStep(DT, '2024-0', 6, 1)).toBeNull();
   });
});
