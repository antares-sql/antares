import { describe, expect, it } from 'vitest';

import { progressiveName } from '@/libs/progressiveName';

describe('progressiveName', () => {
   it('starts from 1 and goes on from the highest number in use', () => {
      expect(progressiveName('Field', [])).toBe('Field_1');
      expect(progressiveName('Field', ['id', 'Field_1'])).toBe('Field_2');
      expect(progressiveName('Field', ['Field_3', 'Field_1'])).toBe('Field_4');
   });

   it('compares the names case-insensitively', () => {
      expect(progressiveName('Field', ['FIELD_1', 'field_2'])).toBe('Field_3');
   });

   it('ignores the names that only look similar', () => {
      expect(progressiveName('Field', ['Field', 'Field_', 'Field_1_copy', 'Field_A8', 'my_Field_7', 'Field_20261218', null])).toBe('Field_1');
   });
});
