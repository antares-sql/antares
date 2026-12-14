import { describe, expect, it } from 'vitest';

import { CHART_TYPES, ChartConfig, ChartField } from '../../../src/common/interfaces/charts';
import {
   changeChartType,
   chartForResults,
   chartTypeUnavailable,
   isNumericField,
   isTemporalField,
   suggestChart,
   validateChartConfig
} from '../../../src/common/libs/charts/chartConfig';

const f = (name: string, type: string): ChartField => ({ name, type });

describe('numeric and temporal columns', () => {
   it('numeric types are numeric whatever the sample', () => {
      expect(isNumericField(f('n', 'INT'), [])).toBe(true);
      expect(isNumericField(f('n', 'DECIMAL'), ['12.50'])).toBe(true);
      expect(isNumericField(f('n', 'BIGINT'), ['9007199254740993'])).toBe(true);
   });

   it('text types are never numeric, even with numeric-looking values', () => {
      expect(isNumericField(f('zip', 'VARCHAR'), ['00123', '45100'])).toBe(false);
   });

   it('unknown types are numeric when every non-null sample value is a number', () => {
      expect(isNumericField(f('n', ''), [1, '2.5', null])).toBe(true);
      expect(isNumericField(f('n', ''), [1, 'abc'])).toBe(false);
      expect(isNumericField(f('n', ''), [null])).toBe(false);
   });

   it('types with a length are recognised', () => {
      expect(isNumericField(f('n', 'decimal(10,2)'), [])).toBe(true);
   });

   it('dates and times are temporal', () => {
      expect(isTemporalField(f('d', 'DATE'))).toBe(true);
      expect(isTemporalField(f('d', 'TIMESTAMP WITH TIME ZONE'))).toBe(true);
      expect(isTemporalField(f('d', 'VARCHAR'))).toBe(false);
   });
});

describe('suggested chart', () => {
   it('date + numbers → line of the first number (measures of other scales would flatten it)', () => {
      const fields = [f('mese', 'DATE'), f('a', 'INT'), f('b', 'DECIMAL')];
      const rows = [{ mese: '2026-01-01', a: 1, b: '2.5' }, { mese: '2026-02-01', a: 3, b: '4.0' }];
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'line', x: 'mese', y: ['a'] });
   });

   it('id columns are not measures', () => {
      const rows = [{ id: 1, name: 'a', store_id: 2, total: 5 }, { id: 2, name: 'b', store_id: 2, total: 7 }];
      const fields = [f('id', 'INT'), f('name', 'VARCHAR'), f('store_id', 'INT'), f('total', 'DECIMAL')];
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'bar', x: 'name', y: ['total'] });
   });

   it('numbers only, one of them an id → bar with the id as category', () => {
      const rows = [{ customerId: 1, total: 5, n: 2 }, { customerId: 2, total: 7, n: 3 }];
      const fields = [f('customerId', 'INT'), f('total', 'DECIMAL'), f('n', 'INT')];
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'bar', x: 'customerId', y: ['total'] });
   });

   it('date + text + one number → line with a series per text value', () => {
      const fields = [f('mese', 'DATE'), f('negozio', 'VARCHAR'), f('totale', 'INT')];
      const rows = [{ mese: '2026-01-01', negozio: 'A', totale: 1 }, { mese: '2026-01-01', negozio: 'B', totale: 2 }];
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'line', x: 'mese', y: ['totale'], seriesBy: 'negozio' });
   });

   it('text + number → bar', () => {
      const fields = [f('cat', 'VARCHAR'), f('n', 'INT')];
      const rows = ['a', 'b', 'c', 'd', 'e'].map((cat, n) => ({ cat, n }));
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'bar', x: 'cat', y: ['n'] });
   });

   it('text + text + one number with a repeated first text → bar with a series per second text', () => {
      const fields = [f('shop', 'VARCHAR'), f('cat', 'VARCHAR'), f('tot', 'INT')];
      const rows = [{ shop: 'A', cat: 'x', tot: 1 }, { shop: 'A', cat: 'y', tot: 2 }];
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'bar', x: 'shop', y: ['tot'], seriesBy: 'cat' });
   });

   it('two numbers → scatter', () => {
      const fields = [f('w', 'FLOAT'), f('h', 'FLOAT')];
      const rows = [{ w: 1, h: 2 }, { w: 3, h: 4 }];
      expect(suggestChart(fields, rows)).toEqual({ v: 1, type: 'scatter', x: 'w', y: ['h'] });
   });

   it('one row with one number → kpi', () => {
      expect(suggestChart([f('total', 'BIGINT')], [{ total: '42' }])).toEqual({ v: 1, type: 'kpi', x: 'total', y: ['total'] });
   });

   it('numbers returned as strings (pg numeric, mysql DECIMAL) count as numbers', () => {
      const fields = [f('cat', 'VARCHAR'), f('n', 'NUMERIC')];
      expect(suggestChart(fields, [{ cat: 'a', n: '12.50' }, { cat: 'b', n: '1' }])?.type).toBe('bar');
   });

   it('nothing to draw → null', () => {
      expect(suggestChart([f('a', 'VARCHAR')], [{ a: 'x' }])).toBeNull();
      expect(suggestChart([f('a', 'VARCHAR'), f('n', 'INT')], [])).toBeNull();
   });
});

describe('available chart types', () => {
   const availableChartTypes = (fields: ChartField[], rows: Record<string, unknown>[]) =>
      CHART_TYPES.filter(type => chartTypeUnavailable(type, fields, rows) === null);

   const categories = (count: number) => Array.from({ length: count }, (_, i) => ({ cat: `c${i}`, n: i }));
   const fields = [f('cat', 'VARCHAR'), f('n', 'INT')];

   it('pie with one text, one number and fewer than 8 categories', () => {
      expect(availableChartTypes(fields, categories(7))).toEqual(['line', 'bar', 'pie']);
   });

   it('no pie with 8 categories', () => {
      expect(availableChartTypes(fields, categories(8))).toEqual(['line', 'bar']);
   });

   it('scatter with two numbers, kpi with one row', () => {
      expect(availableChartTypes([f('a', 'INT'), f('b', 'INT')], [{ a: 1, b: 2 }])).toEqual(['line', 'bar', 'scatter', 'kpi']);
   });

   it('why a type is not available', () => {
      expect(chartTypeUnavailable('bar', fields, categories(3))).toBeNull();
      expect(chartTypeUnavailable('pie', fields, categories(8))).toBe('tooManyCategories');
      expect(chartTypeUnavailable('pie', [f('a', 'INT'), f('b', 'INT')], [{ a: 1, b: 2 }])).toBe('needsText');
      expect(chartTypeUnavailable('scatter', fields, categories(3))).toBe('needsTwoNumbers');
      expect(chartTypeUnavailable('kpi', fields, categories(3))).toBe('needsOneRow');
      expect(chartTypeUnavailable('line', [f('a', 'VARCHAR'), f('b', 'VARCHAR')], [{ a: 'x', b: 'y' }])).toBe('needsNumber');
      expect(chartTypeUnavailable('kpi', [f('a', 'VARCHAR')], [{ a: 'x' }])).toBe('needsNumber');
   });
});

describe('chart config against the result', () => {
   const results = [{ fields: [f('mese', 'DATE'), f('negozio', 'VARCHAR'), f('totale', 'INT')] }];

   it('every column present → ok', () => {
      expect(validateChartConfig({ v: 1, type: 'line', x: 'mese', y: ['totale'], seriesBy: 'negozio' }, results)).toEqual({ ok: true });
   });

   it('missing Y and seriesBy columns are listed', () => {
      expect(validateChartConfig({ v: 1, type: 'line', x: 'mese', y: ['totale', 'media'], seriesBy: 'regione' }, results))
         .toEqual({ ok: false, missing: ['media', 'regione'] });
   });

   it('result index out of range', () => {
      expect(validateChartConfig({ v: 1, type: 'line', x: 'mese', y: ['totale'], resultIndex: 2 }, results))
         .toEqual({ ok: false, missing: [], badResultIndex: true });
   });

   it('duplicated column names do not throw', () => {
      const dup = [{ fields: [f('id', 'INT'), f('id', 'INT')] }];
      expect(validateChartConfig({ v: 1, type: 'scatter', x: 'id', y: ['id'] }, dup)).toEqual({ ok: true });
   });
});

describe('changing the chart type', () => {
   const fields = [f('mese', 'DATE'), f('negozio', 'VARCHAR'), f('a', 'INT'), f('b', 'INT')];
   const rows = [{ mese: '2026-01-01', negozio: 'A', a: 1, b: 2 }];
   const line: ChartConfig = { v: 1, type: 'line', x: 'mese', y: ['a', 'b'], seriesBy: 'negozio', resultIndex: 1 };

   it('line → bar keeps every choice', () => {
      expect(changeChartType(line, 'bar', fields, rows)).toEqual({ ...line, type: 'bar' });
   });

   it('→ pie: text X, one Y, no seriesBy', () => {
      expect(changeChartType(line, 'pie', fields, rows)).toEqual({ v: 1, type: 'pie', x: 'negozio', y: ['a'], resultIndex: 1 });
   });

   it('→ kpi: one column for both', () => {
      expect(changeChartType(line, 'kpi', fields, rows)).toEqual({ v: 1, type: 'kpi', x: 'a', y: ['a'], resultIndex: 1 });
   });

   it('→ scatter: numeric X, the other numbers on Y', () => {
      expect(changeChartType(line, 'scatter', fields, rows)).toEqual({ v: 1, type: 'scatter', x: 'a', y: ['b'], resultIndex: 1 });
   });

   it('kpi → line: X back on a non numeric column', () => {
      const kpi: ChartConfig = { v: 1, type: 'kpi', x: 'a', y: ['a'] };
      expect(changeChartType(kpi, 'line', fields, rows)).toEqual({ v: 1, type: 'line', x: 'mese', y: ['a'] });
   });
});

describe('chart options across types', () => {
   const fields = [f('cat', 'VARCHAR'), f('a', 'INT'), f('b', 'INT')];
   const rows = [{ cat: 'x', a: 1, b: 2 }];

   it('stacked stays between line and bar, horizontal only on bars, area only on lines', () => {
      const bar: ChartConfig = { v: 1, type: 'bar', x: 'cat', y: ['a', 'b'], stacked: true, horizontal: true };
      const line = changeChartType(bar, 'line', fields, rows);
      expect(line.stacked).toBe(true);
      expect(line.horizontal).toBeUndefined();
      expect(changeChartType({ ...line, area: true }, 'bar', fields, rows).area).toBeUndefined();
      expect(changeChartType(bar, 'pie', fields, rows).stacked).toBeUndefined();
   });
});

describe('chart of a new result', () => {
   const sales = { fields: [f('month', 'DATE'), f('total', 'DECIMAL')], rows: [{ month: '2026-01-01', total: 1 }, { month: '2026-02-01', total: 2 }] };
   const shops = { fields: [f('shop', 'VARCHAR'), f('n', 'INT')], rows: [{ shop: 'A', n: 1 }, { shop: 'B', n: 2 }] };

   it('the tab chart stays while its columns are in the result', () => {
      const chart: ChartConfig = { v: 1, type: 'bar', x: 'month', y: ['total'] };
      expect(chartForResults(chart, [sales])).toBe(chart);
   });

   it('a chart whose columns are gone → the one proposed for the result', () => {
      const chart: ChartConfig = { v: 1, type: 'line', x: 'month', y: ['total'] };
      expect(chartForResults(chart, [shops])).toEqual(suggestChart(shops.fields, shops.rows));
   });

   it('no chart yet → the proposed one; nothing to draw → null', () => {
      expect(chartForResults(undefined, [sales])).toEqual(suggestChart(sales.fields, sales.rows));
      expect(chartForResults(undefined, [{ fields: [f('name', 'VARCHAR')], rows: [{ name: 'a' }, { name: 'b' }] }])).toBeNull();
      expect(chartForResults(undefined, [])).toBeNull();
   });
});
