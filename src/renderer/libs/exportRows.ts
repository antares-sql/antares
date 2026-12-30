import { TableField } from 'common/interfaces/antares';
import { ExportFormat, ExportRowsArgs, formatRows } from 'common/libs/exportRows';
import { uniqueColumnNames } from 'common/libs/uniqueColumnNames';

export type { ExportFormat, ExportRowsArgs } from 'common/libs/exportRows';
export { DEFAULT_CSV_OPTIONS, formatRows } from 'common/libs/exportRows';

const MIME_TYPES: Record<ExportFormat, string> = {
   csv: 'text/csv',
   json: 'application/json',
   sql: 'text/sql',
   php: 'application/x-httpd-php',
   md: 'text/markdown'
};

/** Formats offered by the menus, in order: Parquet, where the engine writes it, comes after */
export const rowsFormats = (phpArray: string): { value: ExportFormat; label: string }[] => [
   { value: 'json', label: 'JSON' },
   { value: 'csv', label: 'CSV' },
   { value: 'php', label: phpArray },
   { value: 'sql', label: 'SQL INSERT' },
   { value: 'md', label: 'Markdown' }
];

/**
 * Names of the columns by key of the result rows, where the key of a query has the table too (users.id, or .n for a computed
 * column): the names the export of all the rows gives them
 */
export const exportedNames = (fieldsByKey: Record<string, TableField>): Map<string, string> => {
   const keys = Object.keys(fieldsByKey);
   const names = uniqueColumnNames(keys.map(key => fieldsByKey[key]?.alias || fieldsByKey[key]?.name || key));
   return new Map(keys.map((key, i) => [key, names[i]]));
};

/** An object by key of the result rows (a row, or their fields) by name of the column */
export const withNames = <T>(byKey: Record<string, T>, names: Map<string, string>): Record<string, T> =>
   Object.fromEntries(Object.entries(byKey).map(([key, value]) => [names.get(key) ?? key, value]));

/**
 * Serializes rows in the given format and downloads them as a file
 */
export const exportRows = (args: ExportRowsArgs) => {
   const file = new Blob([formatRows(args)], { type: MIME_TYPES[args.type] });
   const downloadLink = document.createElement('a');
   downloadLink.download = `${args.sqlOptions?.targetTable || args.table}${args.page ? `-${args.page}` : ''}.${args.type}`;
   downloadLink.href = window.URL.createObjectURL(file);
   downloadLink.style.display = 'none';
   document.body.appendChild(downloadLink);
   downloadLink.click();
   downloadLink.remove();
};

/** Rows of the source beyond the ones in the grid: `count` null when unknown (a query read only in part), estimated or a lower bound (`capped`) */
export interface ExportTotal {
   count: number | null;
   estimate: boolean;
   capped: boolean;
}

export interface ExportChoice {
   /** All the rows of the source, not only the ones in the grid */
   all: boolean;
   csvOptions?: ExportRowsArgs['csvOptions'];
   sqlOptions?: ExportRowsArgs['sqlOptions'];
   /** SQL INSERT without the auto increment columns: the database numbers the new rows */
   omitAutoIncrement?: boolean;
}

/** Above it, the export of all the rows can take time and disk space: said once, in the export dialog */
export const LARGE_EXPORT_ROWS = 100000;
/** Rows of an Excel sheet: a CSV with more doesn't open whole */
export const EXCEL_MAX_ROWS = 1048576;

/** Unknown counts are large too: a query can give any number of rows */
export const isLargeExport = (total: ExportTotal | null) => !!total && (total.count === null || total.count >= LARGE_EXPORT_ROWS);
