import { describe, expect, it } from 'vitest';

import { AI_WAVES, wavePath, wavePoints } from '../../../src/renderer/libs/ai/waves';

describe('AI working waves', () => {
   it('every wave starts and ends on the baseline, at any time', () => {
      for (const wave of AI_WAVES) {
         for (const t of [0, 0.7, 3.2, 11]) {
            const points = wavePoints(wave, t, 100, 20);
            expect(points[0]).toEqual([0, 20]);
            expect(points.at(-1)).toEqual([100, 20]);
         }
      }
   });

   it('stays inside the box', () => {
      for (const wave of AI_WAVES) {
         for (const t of [0, 1.3, 5.9]) {
            for (const [x, y] of wavePoints(wave, t, 100, 20)) {
               expect(x).toBeGreaterThanOrEqual(0);
               expect(x).toBeLessThanOrEqual(100);
               expect(y).toBeGreaterThanOrEqual(0);
               expect(y).toBeLessThanOrEqual(20);
            }
         }
      }
   });

   it('moves over time', () => {
      expect(wavePath(AI_WAVES[0], 0, 100, 20)).not.toBe(wavePath(AI_WAVES[0], 1, 100, 20));
   });

   it('is a closed filled shape', () => {
      const d = wavePath(AI_WAVES[1], 2, 100, 20);
      expect(d.startsWith('M0 20')).toBe(true);
      expect(d.endsWith('Z')).toBe(true);
   });
});
