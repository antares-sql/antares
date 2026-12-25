import { describe, expect, it, vi } from 'vitest';

import { cellText } from '@/libs/cellText';
import { draggedWidth, MIN_WIDTH, sampleItems, widestText } from '@/libs/columnWidths';

describe('sampleItems', () => {
   it('keeps every item when they are few', () => {
      expect(sampleItems([1, 2, 3], 3)).toEqual([1, 2, 3]);
   });

   it('takes evenly spaced items, first and last included', () => {
      const sample = sampleItems(Array.from({ length: 1001 }, (_, i) => i), 11);
      expect(sample).toEqual([0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
   });
});

describe('widestText', () => {
   it('finds the widest text, not the longest one', () => {
      const widths: Record<string, number> = { iiii: 8, WW: 20 };
      expect(widestText(['iiii', 'WW'], text => widths[text])).toBe(20);
   });

   it('stops measuring at the limit', () => {
      const measure = vi.fn((text: string) => text.length * 10);
      expect(widestText(['a', 'bbbbbbbbbb', 'c'], measure, 50)).toBe(50);
      expect(measure).toHaveBeenCalledTimes(2);
   });

   it('measures repeated values once and line breaks as a space', () => {
      const measure = vi.fn((text: string) => text.length);
      expect(widestText(['a\r\n  b', 'a b', 'a b'], measure)).toBe(3);
      expect(measure).toHaveBeenCalledTimes(1);
   });
});

describe('draggedWidth', () => {
   it('follows the pointer, mirrored in right-to-left languages', () => {
      expect(draggedWidth(100, 20, false)).toBe(120);
      expect(draggedWidth(100, 20, true)).toBe(80);
      expect(draggedWidth(100, -500, false)).toBe(MIN_WIDTH);
   });
});

describe('cellText', () => {
   it('is the text shown by the grid', () => {
      expect(cellText(null, { type: 'VARCHAR', length: 10 })).toBe('NULL');
      expect(cellText(0, { type: 'INT', length: 10 })).toBe('0');
      expect(cellText('', { type: 'VARCHAR', length: 10 })).toBe('');
      expect(cellText(1e-7, { type: 'DOUBLE', length: 10 })).toBe('0.0000001');
      expect(cellText({ a: 1 }, { type: 'JSON', length: 0 })).toBe('{"a":1}');
      expect(cellText('x'.repeat(300), { type: 'TEXT', length: 0 })).toBe(`${'x'.repeat(250)}...`);
   });
});
