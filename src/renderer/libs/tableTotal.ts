import { TableCount } from 'common/interfaces/tableApis';

import { ExportTotal } from '@/libs/exportRows';

/** `atLeast`: only the rows read so far are known */
export interface ShownTotal {
   count: number;
   type: TableCount['type'] | 'atLeast';
}

interface PageRows {
   page: number;
   /** Rows of a full page */
   limit: number;
   /** Rows of this page */
   rows: number;
}

/** The first page holds all the rows: nothing else to count */
const isWhole = (total: TableCount | null, { page, limit, rows }: PageRows) =>
   page === 1 && (rows < limit || (total?.type === 'exact' && total.count === rows));

/** Total shown above the grid. Null: not known yet, or the same as the rows of the page */
export const shownTotal = (total: TableCount | null, page: PageRows): ShownTotal | null => {
   if (!total || isWhole(total, page)) return null;
   // Missing, or an old estimate: there are more rows in the pages read. Past the last page nothing was read
   const read = page.rows ? (page.page - 1) * page.limit + page.rows : 0;
   if (total.count >= read && total.count) return total;
   return read ? { count: read, type: 'atLeast' } : null;
};

/** Rows of the table beyond the ones of the page, for the export dialog: null when the page holds them all */
export const exportableTotal = (total: TableCount | null, page: PageRows): ExportTotal | null => {
   if (isWhole(total, page)) return null;
   const shown = shownTotal(total, page);
   if (!shown || shown.type === 'atLeast') return { count: null, estimate: true, capped: false };
   return { count: shown.count, estimate: shown.type === 'estimate', capped: shown.type === 'more' };
};
