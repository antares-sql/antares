import { ChartConfig, ChartField, ChartType } from 'common/interfaces/charts';

import * as types from '../../fieldTypes';

/** Rows looked at to guess column kinds */
const SAMPLE_ROWS = 50;
/** A pie is offered only below this number of categories */
const PIE_MAX_CATEGORIES = 8;
/** Slices a pie has at most */
export const PIE_MAX_SLICES = PIE_MAX_CATEGORIES - 1;

const NUMERIC_TYPES = new Set([...types.NUMBER, ...types.FLOAT]);
const TEMPORAL_TYPES = new Set([...types.DATE, ...types.TIME, ...types.DATETIME]);
const KNOWN_NON_NUMERIC = new Set([
   ...types.TEXT,
   ...types.LONG_TEXT,
   ...types.STRUCTURED_TEXT,
   ...types.ARRAY,
   ...types.TEXT_SEARCH,
   ...types.BOOLEAN,
   ...types.BIT,
   ...types.BLOB,
   ...types.UUID,
   ...types.SPATIAL,
   ...types.DATE,
   ...types.TIME,
   ...types.DATETIME
]);

const baseType = (type: string) => (type ?? '').toUpperCase().replace(/\(.*\)/, '').trim();

const isNumberLike = (value: unknown) =>
   (typeof value === 'number' && Number.isFinite(value)) ||
   typeof value === 'bigint' ||
   (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)));

/**
 * Numeric column: a numeric type, or an unknown type (e.g. SQLite expressions) whose sampled values are all numbers.
 * Numbers returned as strings (pg numeric/bigint, mysql2 DECIMAL) count as numbers
 */
export function isNumericField (field: ChartField, sample: unknown[]): boolean {
   const type = baseType(field.type);
   if (NUMERIC_TYPES.has(type)) return true;
   if (KNOWN_NON_NUMERIC.has(type)) return false;
   const values = sample.filter(value => value !== null && value !== undefined);
   return values.length > 0 && values.every(isNumberLike);
}

export function isTemporalField (field: ChartField): boolean {
   return TEMPORAL_TYPES.has(baseType(field.type));
}

interface ColumnKinds {
   numeric: string[];
   temporal: string[];
   text: string[];
}

function classify (fields: ChartField[], rows: Record<string, unknown>[]): ColumnKinds {
   const sample = rows.slice(0, SAMPLE_ROWS);
   const kinds: ColumnKinds = { numeric: [], temporal: [], text: [] };
   const seen = new Set<string>();

   for (const field of fields) {
      if (seen.has(field.name)) continue;
      seen.add(field.name);

      if (isTemporalField(field)) kinds.temporal.push(field.name);
      else if (isNumericField(field, sample.map(row => row[field.name]))) kinds.numeric.push(field.name);
      else kinds.text.push(field.name);
   }

   return kinds;
}

const distinctCount = (rows: Record<string, unknown>[], column: string) => new Set(rows.map(row => row[column])).size;

/** Why a result can't be drawn as a chart type */
export type ChartTypeUnavailable = 'needsNumber' | 'needsTwoColumns' | 'needsTwoNumbers' | 'needsText' | 'tooManyCategories' | 'needsOneRow';

/** Why the result can't be drawn as `type`, null when it can */
export function chartTypeUnavailable (type: ChartType, fields: ChartField[], rows: Record<string, unknown>[]): ChartTypeUnavailable | null {
   const { numeric, text } = classify(fields, rows);
   if (!numeric.length) return 'needsNumber';

   switch (type) {
      case 'line':
      case 'bar':
         // A numeric Y and some other column for X
         return new Set(fields.map(field => field.name)).size > 1 ? null : 'needsTwoColumns';
      case 'scatter':
         return numeric.length >= 2 ? null : 'needsTwoNumbers';
      case 'pie':
         if (!text.length) return 'needsText';
         return distinctCount(rows, text[0]) < PIE_MAX_CATEGORIES ? null : 'tooManyCategories';
      case 'kpi':
         return rows.length === 1 ? null : 'needsOneRow';
   }
}

/** Key columns (`id`, `store_id`, `customerId`): numbers, but labels rather than measures */
const isIdColumn = (name: string) => /^id$|_id$/i.test(name) || /[a-z]Id$/.test(name);

/**
 * The chart Antares proposes for a result, or null when there is nothing to draw. Never a pie.
 * One measure on Y: measures of other scales would flatten it (the Y picker adds more)
 */
export function suggestChart (fields: ChartField[], rows: Record<string, unknown>[]): ChartConfig | null {
   if (!rows.length) return null;
   const { numeric, temporal, text } = classify(fields, rows);
   if (!numeric.length) return null;

   if (rows.length === 1 && fields.length === 1)
      return { v: 1, type: 'kpi', x: numeric[0], y: [numeric[0]] };

   const ids = numeric.filter(isIdColumn);
   const measures = numeric.filter(column => !isIdColumn(column));
   const measure = measures[0] ?? numeric[0];

   if (temporal.length) {
      if (text.length && measures.length <= 1)
         return { v: 1, type: 'line', x: temporal[0], y: [measure], seriesBy: text[0] };
      return { v: 1, type: 'line', x: temporal[0], y: [measure] };
   }

   if (text.length) {
      // e.g. GROUP BY shop, category: one bar per category within each shop
      if (text.length > 1 && measures.length <= 1 && distinctCount(rows, text[0]) < rows.length)
         return { v: 1, type: 'bar', x: text[0], y: [measure], seriesBy: text[1] };
      return { v: 1, type: 'bar', x: text[0], y: [measure] };
   }

   // e.g. GROUP BY customer_id: the id names the bars
   if (ids.length && measures.length)
      return { v: 1, type: 'bar', x: ids[0], y: [measures[0]] };

   if (numeric.length >= 2)
      return { v: 1, type: 'scatter', x: numeric[0], y: [numeric[1]] };

   return null;
}

/** The config for another chart type, keeping what still fits it */
export function changeChartType (config: ChartConfig, type: ChartType, fields: ChartField[], rows: Record<string, unknown>[]): ChartConfig {
   const { numeric, temporal, text } = classify(fields, rows);
   const keep = config.resultIndex !== undefined ? { resultIndex: config.resultIndex } : {};
   const numericY = config.y.filter(col => numeric.includes(col));
   const firstY = numericY[0] ?? numeric[0] ?? config.y[0];

   switch (type) {
      case 'kpi':
         return { v: 1, type, x: firstY, y: [firstY], ...keep };
      case 'pie':
         return { v: 1, type, x: text.includes(config.x) ? config.x : text[0] ?? config.x, y: [firstY], ...keep };
      case 'scatter': {
         const x = numeric.includes(config.x) ? config.x : firstY;
         const y = numericY.filter(col => col !== x);
         return { v: 1, type, x, y: y.length ? y : [numeric.find(col => col !== x) ?? x], ...keep };
      }
      default: {
         // From a kpi or a scatter X lies on a number: back on a date or a text when there is one
         const x = numeric.includes(config.x) && (temporal.length || text.length) ? temporal[0] ?? text[0] : config.x;
         const y = config.y.filter(col => col !== x);
         return {
            v: 1,
            type,
            x,
            y: y.length ? y : [firstY],
            ...(config.seriesBy ? { seriesBy: config.seriesBy } : {}),
            ...(config.stacked ? { stacked: true } : {}),
            ...(type === 'bar' && config.horizontal ? { horizontal: true } : {}),
            ...(type === 'line' && config.area ? { area: true } : {}),
            ...keep
         };
      }
   }
}

export type ChartValidation = { ok: true } | { ok: false; missing: string[]; badResultIndex?: boolean };

/** Checks that the columns of the chart are still in the result */
export function validateChartConfig (config: ChartConfig, results: { fields: ChartField[] }[]): ChartValidation {
   const index = config.resultIndex ?? 0;
   if (index < 0 || index >= results.length) return { ok: false, missing: [], badResultIndex: true };

   const names = new Set(results[index].fields.map(field => field.name));
   const wanted = [config.x, ...config.y, ...(config.seriesBy ? [config.seriesBy] : [])];
   const missing = [...new Set(wanted.filter(column => !names.has(column)))];

   return missing.length ? { ok: false, missing } : { ok: true };
}

/**
 * The chart for new result sets (those with rows): `chart` while its columns are there,
 * otherwise the one proposed for the first result set, null when nothing can be drawn
 */
export function chartForResults (chart: ChartConfig | undefined, results: { fields: ChartField[]; rows: Record<string, unknown>[] }[]): ChartConfig | null {
   if (!results.length) return null;
   if (chart) {
      const check: ChartValidation = validateChartConfig(chart, results);
      if (check.ok) return chart;
   }
   return suggestChart(results[0].fields, results[0].rows);
}
