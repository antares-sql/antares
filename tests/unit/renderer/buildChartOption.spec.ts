import { describe, expect, it } from 'vitest';

import { ChartConfig, ChartField } from '../../../src/common/interfaces/charts';
import { buildChartOption, CHART_MAX_ROWS } from '../../../src/renderer/libs/charts/buildChartOption';

const palette = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#888888'];
const f = (name: string, type: string): ChartField => ({ name, type });

const build = (config: ChartConfig, fields: ChartField[], rows: Record<string, unknown>[], animation = true, patterns = false) =>
   buildChartOption({ config, fields, rows, palette, textColor: '#eeeeee', gridColor: '#999999', tooltipColor: '#333333', animation, patterns, locale: 'it-IT' });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const seriesOf = (option: any) => option.series as any[];

describe('chart option from query rows', () => {
   it('uses at most CHART_MAX_ROWS rows and says so', () => {
      expect(CHART_MAX_ROWS).toBe(1000);
      const rows = Array.from({ length: 1500 }, (_, i) => ({ cat: `c${i}`, n: i }));
      const { option, truncated, rowsUsed } = build({ v: 1, type: 'line', x: 'cat', y: ['n'] }, [f('cat', 'VARCHAR'), f('n', 'INT')], rows);
      expect(truncated).toBe(true);
      expect(rowsUsed).toBe(1000);
      expect(seriesOf(option)[0].data).toHaveLength(1000);
   });

   it('a series per Y column, colored from the palette', () => {
      const rows = [{ cat: 'a', x1: 1, x2: 2 }];
      const { option, truncated } = build({ v: 1, type: 'bar', x: 'cat', y: ['x1', 'x2'] }, [f('cat', 'VARCHAR'), f('x1', 'INT'), f('x2', 'INT')], rows);
      expect(truncated).toBe(false);
      expect(seriesOf(option).map(s => [s.name, s.type])).toEqual([['x1', 'bar'], ['x2', 'bar']]);
      expect(option.color).toEqual(palette);
   });

   it('seriesBy: a series per value, aligned on the X categories', () => {
      const rows = [
         { mese: 'gen', negozio: 'A', tot: 1 },
         { mese: 'gen', negozio: 'B', tot: 2 },
         { mese: 'feb', negozio: 'A', tot: 3 },
         { mese: 'feb', negozio: 'C', tot: 4 }
      ];
      const { option } = build(
         { v: 1, type: 'line', x: 'mese', y: ['tot'], seriesBy: 'negozio' },
         [f('mese', 'VARCHAR'), f('negozio', 'VARCHAR'), f('tot', 'INT')],
         rows
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((option.xAxis as any).data).toEqual(['gen', 'feb']);
      expect(seriesOf(option).map(s => [s.name, s.data])).toEqual([
         ['A', [1, 3]],
         ['B', [2, null]],
         ['C', [null, 4]]
      ]);
   });

   it('without seriesBy a repeated X draws every row, as the grid shows them', () => {
      const rows = [{ shop: 'A', n: 1 }, { shop: 'A', n: 2 }, { shop: 'B', n: 3 }];
      const { option } = build({ v: 1, type: 'bar', x: 'shop', y: ['n'] }, [f('shop', 'VARCHAR'), f('n', 'INT')], rows);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((option.xAxis as any).data).toEqual(['A', 'A', 'B']);
      expect(seriesOf(option)[0].data).toEqual([1, 2, 3]);
   });

   it('seriesBy null value → series named NULL', () => {
      const rows = [{ x: 'a', s: null as string, n: 1 }];
      const { option } = build({ v: 1, type: 'bar', x: 'x', y: ['n'], seriesBy: 's' }, [f('x', 'VARCHAR'), f('s', 'VARCHAR'), f('n', 'INT')], rows);
      expect(seriesOf(option)[0].name).toBe('NULL');
   });

   it('null Y is a gap, numeric strings become numbers', () => {
      const rows = [{ x: 'a', n: '12.50' }, { x: 'b', n: null }, { x: 'c', n: '9007199254740993' }];
      const { option } = build({ v: 1, type: 'line', x: 'x', y: ['n'] }, [f('x', 'VARCHAR'), f('n', 'NUMERIC')], rows);
      expect(seriesOf(option)[0].data).toEqual([12.5, null, Number('9007199254740993')]);
   });

   it('date X → time axis with [x, y] points; text X → category axis', () => {
      const rows = [{ d: '2026-01-01', n: 1 }];
      const time = build({ v: 1, type: 'line', x: 'd', y: ['n'] }, [f('d', 'DATE'), f('n', 'INT')], rows).option;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((time.xAxis as any).type).toBe('time');
      expect(seriesOf(time)[0].data).toEqual([[new Date(2026, 0, 1).getTime(), 1]]);

      const cat = build({ v: 1, type: 'line', x: 'd', y: ['n'] }, [f('d', 'VARCHAR'), f('n', 'INT')], rows).option;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((cat.xAxis as any).type).toBe('category');
   });

   it('timestamps as the drivers give them → the wall-clock time the grid shows', () => {
      const rows = [
         { d: '2022-01-23 13:03:52.212496+00', n: 1 }, // PostgreSQL timestamptz
         { d: '2022-01-24T08:00:00', n: 2 },
         { d: '2022-01-25 09:30:00+05:30', n: 3 },
         { d: new Date(2022, 0, 26, 10, 0, 0), n: 4 },
         { d: 'not a date', n: 5 },
         { d: null, n: 6 }
      ];
      const { option } = build({ v: 1, type: 'line', x: 'd', y: ['n'] }, [f('d', 'TIMESTAMP WITH TIME ZONE'), f('n', 'INT')], rows);
      expect(seriesOf(option)[0].data).toEqual([
         [new Date(2022, 0, 23, 13, 3, 52, 212).getTime(), 1],
         [new Date(2022, 0, 24, 8, 0, 0).getTime(), 2],
         [new Date(2022, 0, 25, 9, 30, 0).getTime(), 3],
         [new Date(2022, 0, 26, 10, 0, 0).getTime(), 4]
      ]);
   });

   it('TIME columns stay on a category axis', () => {
      const { option } = build({ v: 1, type: 'line', x: 't', y: ['n'] }, [f('t', 'TIME'), f('n', 'INT')], [{ t: '12:30:00', n: 1 }]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((option.xAxis as any).type).toBe('category');
   });

   it('scatter → [x, y] pairs on value axes, rows with nulls skipped', () => {
      const rows = [{ w: '1', h: 2 }, { w: null, h: 3 }];
      const { option } = build({ v: 1, type: 'scatter', x: 'w', y: ['h'] }, [f('w', 'FLOAT'), f('h', 'FLOAT')], rows);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((option.xAxis as any).type).toBe('value');
      expect(seriesOf(option)[0]).toMatchObject({ type: 'scatter', data: [[1, 2]] });
   });

   it('pie → one series of { name, value }', () => {
      const rows = [{ cat: 'a', n: '3' }, { cat: null as string, n: 1 }];
      const { option } = build({ v: 1, type: 'pie', x: 'cat', y: ['n'] }, [f('cat', 'VARCHAR'), f('n', 'INT')], rows);
      expect(seriesOf(option)).toHaveLength(1);
      expect(seriesOf(option)[0]).toMatchObject({ type: 'pie', data: [{ name: 'a', value: 3 }, { name: 'NULL', value: 1 }] });
   });

   it('kpi → no axes, the value formatted for the locale', () => {
      const { option } = build({ v: 1, type: 'kpi', x: 'tot', y: ['tot'] }, [f('tot', 'DECIMAL')], [{ tot: '1234567.5' }]);
      expect(option.xAxis).toBeUndefined();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const texts = (option.graphic as any[]).map(g => g.style.text);
      expect(texts).toContain(new Intl.NumberFormat('it-IT').format(1234567.5));
      expect(texts).toContain('tot');
   });

   it('always accessible; animation follows the input', () => {
      const rows = [{ x: 'a', n: 1 }];
      const fields = [f('x', 'VARCHAR'), f('n', 'INT')];
      const on = build({ v: 1, type: 'bar', x: 'x', y: ['n'] }, fields, rows, true).option;
      const off = build({ v: 1, type: 'bar', x: 'x', y: ['n'] }, fields, rows, false).option;
      expect(on.aria).toEqual({ enabled: true, decal: { show: false } });
      expect(on.animation).toBe(true);
      expect(off.animation).toBe(false);
   });

   it('fill patterns only when the setting asks for them', () => {
      const rows = [{ x: 'a', n: 1 }];
      const fields = [f('x', 'VARCHAR'), f('n', 'INT')];
      expect(build({ v: 1, type: 'bar', x: 'x', y: ['n'] }, fields, rows, true, true).option.aria).toEqual({ enabled: true, decal: { show: true } });
   });

   it('tooltip in the theme colors, numbers formatted for the locale', () => {
      const rows = [{ x: 'a', n: 1234.5 }];
      const fields = [f('x', 'VARCHAR'), f('n', 'DECIMAL')];
      for (const type of ['bar', 'pie', 'scatter'] as const) {
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const tooltip = build({ v: 1, type, x: type === 'scatter' ? 'n' : 'x', y: ['n'] }, fields, rows).option.tooltip as any;
         expect(tooltip.backgroundColor).toBe('#333333');
         expect(tooltip.textStyle.color).toBe('#eeeeee');
         expect(tooltip.valueFormatter(1234.5)).toBe(new Intl.NumberFormat('it-IT').format(1234.5));
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const yAxis = build({ v: 1, type: 'bar', x: 'x', y: ['n'] }, fields, rows).option.yAxis as any;
      expect(yAxis.axisLabel.formatter(10000)).toBe(new Intl.NumberFormat('it-IT').format(10000));
   });

   it('time axis tooltip: DATE columns without the time, timestamps with it', () => {
      const ms = new Date(2026, 3, 1, 15, 30).getTime();
      const at = (type: string) => {
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const xAxis = build({ v: 1, type: 'line', x: 'd', y: ['n'] }, [f('d', type), f('n', 'INT')], [{ d: ms, n: 1 }]).option.xAxis as any;
         return xAxis.axisPointer.label.formatter({ value: ms });
      };
      expect(at('DATE')).toBe(new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium' }).format(ms));
      expect(at('TIMESTAMP')).toBe(new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'medium' }).format(ms));
   });

   it('category labels: all shown, slanted and cut when many or long', () => {
      const fields = [f('x', 'VARCHAR'), f('n', 'INT')];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const labelsOf = (rows: Record<string, unknown>[]) => (build({ v: 1, type: 'bar', x: 'x', y: ['n'] }, fields, rows).option.xAxis as any).axisLabel;

      const few = labelsOf([{ x: 'a', n: 1 }, { x: 'b', n: 2 }]);
      expect(few.interval).toBe(0);
      expect(few.rotate).toBe(0);

      const many = labelsOf(Array.from({ length: 16 }, (_, i) => ({ x: `Category ${i}`, n: i })));
      expect(many.interval).toBe(0);
      expect(many.rotate).toBe(45);
      expect(many.overflow).toBe('truncate');

      const long = labelsOf([{ x: 'A rather long category name', n: 1 }, { x: 'b', n: 2 }]);
      expect(long.rotate).toBe(45);

      // Too many to show each one: ECharts picks which
      expect(labelsOf(Array.from({ length: 200 }, (_, i) => ({ x: `c${i}`, n: i }))).interval).toBe('auto');
   });

   it('stacked: every series on one stack', () => {
      const rows = [{ x: 'a', p: 1, q: 2 }];
      const fields = [f('x', 'VARCHAR'), f('p', 'INT'), f('q', 'INT')];
      const stacked = seriesOf(build({ v: 1, type: 'bar', x: 'x', y: ['p', 'q'], stacked: true }, fields, rows).option);
      expect(stacked.map(s => s.stack)).toEqual(['total', 'total']);
      const side = seriesOf(build({ v: 1, type: 'bar', x: 'x', y: ['p', 'q'] }, fields, rows).option);
      expect(side.map(s => s.stack)).toEqual([undefined, undefined]);
   });

   it('area: lines filled', () => {
      const rows = [{ x: 'a', p: 1 }];
      const fields = [f('x', 'VARCHAR'), f('p', 'INT')];
      expect(seriesOf(build({ v: 1, type: 'line', x: 'x', y: ['p'], area: true }, fields, rows).option)[0].areaStyle).toBeDefined();
      expect(seriesOf(build({ v: 1, type: 'line', x: 'x', y: ['p'] }, fields, rows).option)[0].areaStyle).toBeUndefined();
   });

   it('horizontal bars: categories on the Y axis, first row on top', () => {
      const rows = [{ x: 'a', p: 1 }, { x: 'b', p: 2 }];
      const { option } = build({ v: 1, type: 'bar', x: 'x', y: ['p'], horizontal: true }, [f('x', 'VARCHAR'), f('p', 'INT')], rows);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const [xAxis, yAxis] = [option.xAxis as any, option.yAxis as any];
      expect(yAxis.type).toBe('category');
      expect(yAxis.data).toEqual(['a', 'b']);
      expect(yAxis.inverse).toBe(true);
      expect(xAxis.type).toBe('value');
   });

   it('zoom slider on long axes only', () => {
      const fields = [f('x', 'VARCHAR'), f('p', 'INT')];
      const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ x: `c${i}`, p: i }));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const zoomOf = (option: any) => option.dataZoom as any[] | undefined;
      expect(zoomOf(build({ v: 1, type: 'line', x: 'x', y: ['p'] }, fields, rows(20)).option)).toBeUndefined();
      const long = zoomOf(build({ v: 1, type: 'line', x: 'x', y: ['p'] }, fields, rows(200)).option);
      expect(long.map(z => z.type)).toEqual(['slider', 'inside']);
      expect(long[0].xAxisIndex).toBe(0);
      const horizontal = zoomOf(build({ v: 1, type: 'bar', x: 'x', y: ['p'], horizontal: true }, fields, rows(200)).option);
      expect(horizontal[0].yAxisIndex).toBe(0);
   });
});
