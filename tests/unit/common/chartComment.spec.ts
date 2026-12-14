import { describe, expect, it } from 'vitest';

import { ChartConfig } from '../../../src/common/interfaces/charts';
import { CHART_COMMENT_PREFIX, extractChartComment, writeChartComment } from '../../../src/common/libs/charts/chartComment';

const cfg: ChartConfig = { v: 1, type: 'line', x: 'mese', y: ['totale'] };
const line = `${CHART_COMMENT_PREFIX}${JSON.stringify(cfg)}`;

describe('chart stored as a trailing comment of a .sql file', () => {
   it('round trip', () => {
      const file = writeChartComment('SELECT 1', cfg);
      expect(file).toBe(`SELECT 1\n${line}\n`);
      expect(extractChartComment(file)).toEqual({ sql: 'SELECT 1', chart: cfg });
   });

   it('writing again keeps a single comment', () => {
      const file = writeChartComment(writeChartComment('SELECT 1', cfg), { ...cfg, type: 'bar' });
      expect(file.split(CHART_COMMENT_PREFIX)).toHaveLength(2);
      expect(extractChartComment(file).chart?.type).toBe('bar');
   });

   it('null chart removes the comment', () => {
      expect(writeChartComment(`SELECT 1\n${line}\n`, null)).toBe('SELECT 1');
   });

   it('no comment → sql unchanged, no chart', () => {
      expect(extractChartComment('SELECT 1\n')).toEqual({ sql: 'SELECT 1\n', chart: null });
      expect(writeChartComment('SELECT 1\n', null)).toBe('SELECT 1\n');
   });

   it('CRLF files keep their line endings', () => {
      const file = writeChartComment('SELECT 1\r\nFROM t', cfg);
      expect(file).toBe(`SELECT 1\r\nFROM t\r\n${line}\r\n`);
      expect(extractChartComment(file)).toEqual({ sql: 'SELECT 1\r\nFROM t', chart: cfg });
   });

   it('invalid JSON or unknown version → no chart, file untouched', () => {
      const broken = `SELECT 1\n${CHART_COMMENT_PREFIX}{"v":1,"type":\n`;
      expect(extractChartComment(broken)).toEqual({ sql: broken, chart: null });
      const future = `SELECT 1\n${CHART_COMMENT_PREFIX}${JSON.stringify({ ...cfg, v: 2 })}\n`;
      expect(extractChartComment(future)).toEqual({ sql: future, chart: null });
   });

   it('a comment that is not on the last non-empty line is ignored', () => {
      const file = `${line}\nSELECT 1\n`;
      expect(extractChartComment(file)).toEqual({ sql: file, chart: null });
   });

   it('blank lines after the comment are tolerated', () => {
      expect(extractChartComment(`SELECT 1\n${line}\n\n  \n`)).toEqual({ sql: 'SELECT 1', chart: cfg });
   });
});
