import { CHART_TYPES, ChartConfig } from 'common/interfaces/charts';

/** Last line of a .sql file that carries its chart: the file stays valid SQL for any other tool */
export const CHART_COMMENT_PREFIX = '-- antares:chart ';

function parseChart (json: string): ChartConfig | null {
   try {
      const chart = JSON.parse(json);
      if (!chart || typeof chart !== 'object' || chart.v !== 1) return null;
      if (!CHART_TYPES.includes(chart.type) || typeof chart.x !== 'string') return null;
      if (!Array.isArray(chart.y) || !chart.y.length || !chart.y.every((col: unknown) => typeof col === 'string')) return null;
      if (chart.seriesBy !== undefined && typeof chart.seriesBy !== 'string') return null;
      if (chart.resultIndex !== undefined && !Number.isInteger(chart.resultIndex)) return null;
      return chart as ChartConfig;
   }
   catch {
      return null;
   }
}

/** Splits a .sql file into the query and its chart; a missing or unreadable comment leaves the text as it is */
export function extractChartComment (sql: string): { sql: string; chart: ChartConfig | null } {
   const match = /(\r?\n|^)([^\r\n]*)\s*$/.exec(sql);
   if (!match) return { sql, chart: null };

   const lastLine = match[2].trim();
   if (!lastLine.startsWith(CHART_COMMENT_PREFIX.trim())) return { sql, chart: null };

   const chart = parseChart(lastLine.slice(CHART_COMMENT_PREFIX.trim().length));
   if (!chart) return { sql, chart: null };

   return { sql: sql.slice(0, match.index), chart };
}

/** The .sql file content: the query followed by the chart comment, if any (a previous comment is replaced) */
export function writeChartComment (sql: string, chart: ChartConfig | null): string {
   const query = extractChartComment(sql).sql;
   if (!chart) return query;

   const eol = query.includes('\r\n') ? '\r\n' : '\n';
   return `${query.replace(/\s+$/, '')}${eol}${CHART_COMMENT_PREFIX}${JSON.stringify(chart)}${eol}`;
}
