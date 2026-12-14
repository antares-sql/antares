import * as types from 'common/fieldTypes';
import { ChartConfig, ChartField } from 'common/interfaces/charts';
import type { BarSeriesOption, LineSeriesOption, PieSeriesOption, ScatterSeriesOption } from 'echarts/charts';
import type {
   AriaComponentOption,
   DataZoomComponentOption,
   GraphicComponentOption,
   GridComponentOption,
   LegendComponentOption,
   TooltipComponentOption
} from 'echarts/components';
import type { ComposeOption } from 'echarts/core';

/** Option of the pieces registered in ./echarts.ts */
export type EChartsOption = ComposeOption<
   LineSeriesOption | BarSeriesOption | ScatterSeriesOption | PieSeriesOption |
   GridComponentOption | DataZoomComponentOption | TooltipComponentOption | LegendComponentOption | AriaComponentOption | GraphicComponentOption
>;

/** Rows a chart draws at most: the grid can hold far more, the UI says the chart uses the first ones */
export const CHART_MAX_ROWS = 1000;

const NULL_LABEL = 'NULL';
const TIME_AXIS_TYPES = new Set([...types.DATE, ...types.DATETIME]);

export interface ChartOptionInput {
   config: ChartConfig;
   fields: ChartField[];
   rows: Record<string, unknown>[];
   /** Series colors, from the theme */
   palette: string[];
   textColor: string;
   gridColor: string;
   /** Tooltip background, as the app's menus */
   tooltipColor: string;
   animation: boolean;
   /** Fill patterns on the marks besides the colors (setting, for color blindness and print) */
   patterns?: boolean;
   locale: string;
}

export interface ChartOptionResult {
   option: EChartsOption;
   truncated: boolean;
   rowsUsed: number;
}

const toNumber = (value: unknown): number | null => {
   if (value === null || value === undefined || value === '') return null;
   const num = typeof value === 'number' ? value : Number(value);
   return Number.isFinite(num) ? num : null;
};

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * Milliseconds of a date or timestamp cell, null when it isn't one. Strings are read as the
 * wall-clock time they spell, offset ignored, so the axis shows the times the grid shows
 * (ECharts can't read forms like PostgreSQL's `2022-01-23 13:03:52.212496+00`)
 */
export const toTime = (value: unknown): number | null => {
   if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
   if (typeof value === 'number') return Number.isFinite(value) ? value : null;
   if (typeof value !== 'string') return null;
   const match = DATE_TIME.exec(value.trim());
   if (!match) return null;
   const [, year, month, day, hours = '0', minutes = '0', seconds = '0', fraction = '0'] = match;
   const ms = Number(fraction.padEnd(3, '0').slice(0, 3));
   const time = new Date(+year, +month - 1, +day, +hours, +minutes, +seconds, ms).getTime();
   return Number.isNaN(time) ? null : time;
};

const toLabel = (value: unknown): string => {
   if (value === null || value === undefined) return NULL_LABEL;
   if (value instanceof Date) return value.toISOString();
   return String(value);
};

const isTimeAxis = (fields: ChartField[], column: string) => {
   const field = fields.find(f => f.name === column);
   return !!field && TIME_AXIS_TYPES.has((field.type ?? '').toUpperCase().replace(/\(.*\)/, '').trim());
};

const isDateOnly = (fields: ChartField[], column: string) =>
   types.DATE.includes((fields.find(f => f.name === column)?.type ?? '').toUpperCase().replace(/\(.*\)/, '').trim());

/** Distinct values in order of first appearance */
const distinct = (rows: Record<string, unknown>[], column: string) => [...new Set(rows.map(row => toLabel(row[column])))];

/** Labels at most this many are each shown (slanted when they don't fit side by side) */
const MAX_SHOWN_LABELS = 60;

/** Category axis labels: every one shown, slanted and cut when they are many or long */
const categoryLabels = (categories: string[], color: string) => {
   const longest = Math.max(0, ...categories.map(category => category.length));
   const slanted = categories.length > 8 || longest > 12;
   return {
      color,
      interval: categories.length <= MAX_SHOWN_LABELS ? 0 : 'auto' as const,
      rotate: slanted ? 45 : 0,
      width: 120,
      overflow: 'truncate' as const
   };
};

interface SeriesData {
   name: string;
   data: unknown[];
}

/** Line and bar series: one per Y column, or one per seriesBy value (× Y column when there are several) */
function axisSeries (config: ChartConfig, rows: Record<string, unknown>[], timeAxis: boolean, categories: string[]): SeriesData[] {
   const groups = config.seriesBy ? distinct(rows, config.seriesBy) : [null];
   const series: SeriesData[] = [];

   for (const group of groups) {
      const groupRows = group === null ? rows : rows.filter(row => toLabel(row[config.seriesBy]) === group);

      for (const column of config.y) {
         const name = group === null ? column : config.y.length > 1 ? `${group} · ${column}` : group;

         if (timeAxis) {
            series.push({
               name,
               data: groupRows
                  .map(row => [toTime(row[config.x]), toNumber(row[column])])
                  .filter(([time]) => time !== null)
            });
            continue;
         }

         if (group === null) {
            series.push({ name, data: groupRows.map(row => toNumber(row[column])) });
            continue;
         }

         const byCategory = new Map<string, number | null>();
         for (const row of groupRows) {
            const key = toLabel(row[config.x]);
            if (!byCategory.has(key)) byCategory.set(key, toNumber(row[column]));
         }
         series.push({ name, data: categories.map(category => byCategory.has(category) ? byCategory.get(category) : null) });
      }
   }

   return series;
}

/** The ECharts option drawing `rows` as `config` says. Pure: no DOM, no ECharts instance */
export function buildChartOption (input: ChartOptionInput): ChartOptionResult {
   const { config, fields, palette, textColor, gridColor, tooltipColor, animation, patterns = false, locale } = input;
   const rows = input.rows.slice(0, CHART_MAX_ROWS);
   const truncated = input.rows.length > CHART_MAX_ROWS;

   const base: EChartsOption = {
      animation,
      backgroundColor: 'transparent',
      color: palette,
      textStyle: { color: textColor },
      aria: { enabled: true, decal: { show: patterns } }
   };

   const numberFormat = new Intl.NumberFormat(locale);
   const formatNumber = (value: unknown) => typeof value === 'number' ? numberFormat.format(value) : String(value ?? NULL_LABEL);
   const tooltip = (trigger: 'axis' | 'item') => ({
      trigger,
      backgroundColor: tooltipColor,
      borderColor: gridColor,
      textStyle: { color: textColor },
      valueFormatter: formatNumber
   });

   const axisStyle = {
      axisLine: { lineStyle: { color: gridColor } },
      axisLabel: { color: textColor },
      splitLine: { lineStyle: { color: gridColor, opacity: 0.3 } }
   };
   const legend = (count: number) => ({ show: count > 1, type: 'scroll' as const, top: 0, textStyle: { color: textColor }, pageTextStyle: { color: textColor } });
   const grid = { left: 16, right: 24, top: 40, bottom: 16, containLabel: true };

   let option: EChartsOption;

   switch (config.type) {
      case 'kpi': {
         const value = toNumber(rows[0]?.[config.y[0]]);
         option = {
            ...base,
            graphic: [
               {
                  type: 'text',
                  left: 'center',
                  top: 'middle',
                  style: { text: value === null ? NULL_LABEL : new Intl.NumberFormat(locale).format(value), fontSize: 48, fontWeight: 'bold', fill: textColor }
               },
               {
                  type: 'text',
                  left: 'center',
                  top: '62%',
                  style: { text: config.y[0], fontSize: 16, fill: textColor, opacity: 0.7 }
               }
            ]
         };
         break;
      }
      case 'pie': {
         const data = rows.map(row => ({ name: toLabel(row[config.x]), value: toNumber(row[config.y[0]]) }));
         option = {
            ...base,
            tooltip: tooltip('item'),
            legend: legend(data.length),
            series: [{ type: 'pie', name: config.y[0], radius: ['0%', '70%'], data, label: { color: textColor } }]
         };
         break;
      }
      case 'scatter': {
         const series = config.y.map(column => ({
            type: 'scatter' as const,
            name: column,
            data: rows
               .map(row => [toNumber(row[config.x]), toNumber(row[column])])
               .filter(([x, y]) => x !== null && y !== null)
         }));
         option = {
            ...base,
            tooltip: tooltip('item'),
            legend: legend(series.length),
            grid,
            xAxis: { type: 'value', name: config.x, scale: true, ...axisStyle },
            yAxis: { type: 'value', scale: true, ...axisStyle, axisLabel: { color: textColor, formatter: formatNumber } },
            series
         };
         break;
      }
      default: {
         const timeAxis = isTimeAxis(fields, config.x);
         const timeFormat = new Intl.DateTimeFormat(locale, isDateOnly(fields, config.x) ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'medium' });
         // With seriesBy the X values are shared by the series; without, every row is a point, as in the grid
         const categories = timeAxis ? [] : config.seriesBy ? distinct(rows, config.x) : rows.map(row => toLabel(row[config.x]));
         // Time keeps its axis across: [time, value] points
         const horizontal = config.type === 'bar' && !!config.horizontal && !timeAxis;
         const series = axisSeries(config, rows, timeAxis, categories).map(s => ({
            ...s,
            type: config.type as 'line' | 'bar',
            ...(config.type === 'line' ? { showSymbol: rows.length <= 100 } : {}),
            ...(config.stacked ? { stack: 'total' } : {}),
            ...(config.type === 'line' && config.area ? { areaStyle: { opacity: config.stacked ? 0.5 : 0.2 } } : {})
         }));
         const categoryAxis = timeAxis
            ? {
               type: 'time' as const,
               ...axisStyle,
               // Header of the tooltip: DATE columns have no time of day
               axisPointer: { label: { formatter: ({ value }: { value: unknown }) => timeFormat.format(value as number) } }
            }
            : {
               type: 'category' as const,
               data: categories,
               ...axisStyle,
               axisLabel: horizontal ? { ...categoryLabels(categories, textColor), rotate: 0 } : categoryLabels(categories, textColor),
               // Horizontal: the first row on top, as in the grid
               ...(horizontal ? { inverse: true } : {})
            };
         const valueAxis = { type: 'value' as const, ...axisStyle, axisLabel: { color: textColor, formatter: formatNumber } };
         const points = timeAxis ? rows.length : categories.length;
         const zoom = points > MAX_SHOWN_LABELS;
         const zoomAxis = horizontal ? { yAxisIndex: 0 } : { xAxisIndex: 0 };
         option = {
            ...base,
            tooltip: tooltip('axis'),
            legend: legend(series.length),
            grid: zoom ? { ...grid, ...(horizontal ? { right: grid.right + 40 } : { bottom: grid.bottom + 40 }) } : grid,
            xAxis: horizontal ? valueAxis : categoryAxis,
            yAxis: horizontal ? categoryAxis : valueAxis,
            ...(zoom
               ? {
                  // Long axes: a slider, and Ctrl + wheel or drag inside the chart
                  dataZoom: [
                     {
                        type: 'slider',
                        ...zoomAxis,
                        textStyle: { color: textColor },
                        borderColor: gridColor,
                        ...(horizontal ? { right: 12 } : { bottom: 14 })
                     },
                     { type: 'inside', ...zoomAxis, zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false }
                  ]
               }
               : {}),
            series
         };
      }
   }

   return { option, truncated, rowsUsed: rows.length };
}
