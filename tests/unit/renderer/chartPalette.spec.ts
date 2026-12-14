import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { BUILT_IN_CHART_PALETTES, readChartPalette } from '../../../src/renderer/libs/charts/palette';

const seriesIn = (file: string) => [...fs.readFileSync(path.resolve('src/renderer/scss/themes', file), 'utf8')
   .matchAll(/--chart-series-\d: (#[0-9a-f]{6});/g)].map(m => m[1]);

describe('chart palette', () => {
   it('the fallbacks match the built-in themes', () => {
      expect(BUILT_IN_CHART_PALETTES.dark).toEqual(seriesIn('dark-theme.scss'));
      expect(BUILT_IN_CHART_PALETTES.light).toEqual(seriesIn('light-theme.scss'));
   });

   it('reads the eight tokens, falling back to the built-in color of the appearance', () => {
      const values: Record<string, string> = { '--chart-series-1': ' #000000 ', '--chart-series-2': '' };
      const palette = readChartPalette(name => values[name] ?? '', 'light');
      expect(palette).toHaveLength(8);
      expect(palette[0]).toBe('#000000');
      expect(palette[1]).toBe(BUILT_IN_CHART_PALETTES.light[1]);
   });
});
