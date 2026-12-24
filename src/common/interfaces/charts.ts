export type ChartType = 'line' | 'bar' | 'scatter' | 'pie' | 'kpi';

export const CHART_TYPES: ChartType[] = ['line', 'bar', 'scatter', 'pie', 'kpi'];

/** Chart of a query result: saved with the tab, the saved query and the .sql file */
export interface ChartConfig {
   /** Version, for future migrations */
   v: 1;
   type: ChartType;
   /** Column of the X axis (for kpi, the column shown) */
   x: string;
   /** One series per column */
   y: string[];
   /** Column whose values make a series each */
   seriesBy?: string;
   /** Which result set, among those with rows, when the query returns more than one */
   resultIndex?: number;
   /** Line and bar: the series stacked on each other */
   stacked?: boolean;
   /** Bar: categories on the Y axis */
   horizontal?: boolean;
   /** Line: filled below the line */
   area?: boolean;
}

export type ResultView = 'grid' | 'chart' | 'plan';

/**
 * A column of the result as the chart sees it: `name` is the grid header (the row key when
 * several columns share that header), the name configs use; `key` reads the cell in the driver's row
 */
export interface ChartField {
   name: string;
   key?: string;
   type: string;
}
