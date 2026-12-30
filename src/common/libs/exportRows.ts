/** Rows serialized as CSV, JSON, SQL INSERT, PHP array or Markdown: by the grid for the rows shown, by main for all of them */
import { ClientCode } from 'common/interfaces/antares';
import { formatDateTime } from 'common/libs/dates';
import { rowsWithJsonValues, rowsWithNestedJson } from 'common/libs/exactJson';
import { nonFiniteAsText } from 'common/libs/finiteValues';
import { plainNumber } from 'common/libs/plainNumber';
import { jsonToSqlInsert } from 'common/libs/sqlUtils';
import * as json2php from 'json2php';

export type ExportFormat = 'csv' | 'json' | 'sql' | 'php' | 'md';

export interface ExportRowsArgs {
   type: ExportFormat;
   content: object[];
   table: string;
   page?: number;
   client?: ClientCode;
   fields?: {
      [key: string]: {type: string; datePrecision: number};
   };
   sqlOptions?: {
      sqlInsertAfter: number;
      sqlInsertDivider: 'bytes' | 'rows';
      targetTable: string;
   };
   csvOptions?: {
      header: boolean;
      fieldDelimiter: string;
      linesTerminator: string;
      stringDelimiter: string;
   };
}

export const DEFAULT_CSV_OPTIONS: ExportRowsArgs['csvOptions'] = {
   header: true,
   fieldDelimiter: ';',
   linesTerminator: '\\n',
   stringDelimiter: 'double'
};

/** Options read from the settings file, which can hold anything. Without a field delimiter the columns run together */
export const isCsvOptions = (value: unknown): value is ExportRowsArgs['csvOptions'] => {
   const options = value as ExportRowsArgs['csvOptions'];
   return !!options && typeof options === 'object' &&
      typeof options.header === 'boolean' &&
      typeof options.fieldDelimiter === 'string' && options.fieldDelimiter !== '' &&
      typeof options.linesTerminator === 'string' && options.linesTerminator !== '' &&
      ['', 'single', 'double'].includes(options.stringDelimiter);
};

// Cells wider than this are not used to pad the whole column, so a single long text value doesn't bloat every row
const MD_MAX_PAD_WIDTH = 40;

const markdownCell = (col: unknown): string => {
   let value: string;

   if (col === null || col === undefined) value = 'NULL';
   else if (col instanceof Date) value = formatDateTime(col, 'YYYY-MM-DD HH:mm:ss');
   else if (col instanceof Buffer) value = col.toString('base64');
   else if (col instanceof Uint8Array) value = Buffer.from(col).toString('base64');
   else if (typeof col === 'object') value = JSON.stringify(col, nonFiniteAsText);
   else value = String(plainNumber(col));

   return value
      .replaceAll('|', '\\|')
      .replace(/\r\n|\r|\n/g, '<br>');
};

export interface MarkdownLayout {
   headers: string[];
   widths: number[];
   isNumeric: boolean[];
}

/** Widths and alignment of the columns of a Markdown table, from its rows (from the first block, writing in blocks) */
export const markdownLayout = (rows: object[]): MarkdownLayout => {
   const headers = Object.keys(rows[0]);
   const rawRows = rows.map(row => Object.values(row));
   const isNumeric = headers.map((_, i) => {
      const values = rawRows.map(row => row[i]).filter(val => val !== null && val !== undefined);
      return values.length > 0 && values.every(val => typeof val === 'number' || typeof val === 'bigint');
   });
   const widths = headers.map((header, i) => Math.min(
      MD_MAX_PAD_WIDTH,
      Math.max(3, header.length, ...rawRows.map(row => markdownCell(row[i]).length))
   ));
   return { headers, widths, isNumeric };
};

const markdownLine = ({ widths, isNumeric }: MarkdownLayout, cells: string[]) => `| ${cells.map((cell, i) => isNumeric[i]
   ? cell.padStart(widths[i])
   : cell.padEnd(widths[i])).join(' | ')} |`;

/** Header and separator of a Markdown table */
export const markdownHead = (layout: MarkdownLayout) => [
   markdownLine(layout, layout.headers.map(header => markdownCell(header))),
   `| ${layout.widths.map((width, i) => layout.isNumeric[i]
      ? `${'-'.repeat(width - 1)}:`
      : '-'.repeat(width)).join(' | ')} |`
];

export const markdownLines = (layout: MarkdownLayout, rows: object[]) =>
   rows.map(row => markdownLine(layout, Object.values(row).map(markdownCell)));

const rowsToMarkdown = (rows: object[]): string => {
   if (!rows.length) return '';
   const layout = markdownLayout(rows);
   return [...markdownHead(layout), ...markdownLines(layout, rows)].join('\n');
};

/** Lines of a CSV: the header (when asked) and one per row */
export const csvLines = (rows: object[], csvOptions: ExportRowsArgs['csvOptions'], withHeader: boolean) => {
   const sd = csvOptions.stringDelimiter === 'single'
      ? '\''
      : csvOptions.stringDelimiter === 'double'
         ? '"'
         : '';
   const fd = csvOptions.fieldDelimiter.replaceAll('\\t', '\t'); // A tab can only be typed as an escape
   const lines: string[] = [];

   // A delimiter inside a text is doubled, as CSV readers expect
   const quoted = (text: string) => `${sd}${sd ? text.replaceAll(sd, sd + sd) : text}${sd}`;

   if (rows.length && withHeader && csvOptions.header) {
      lines.push(Object.keys(rows[0]).map(name => {
         if (!sd) return name;
         const needsQuotes = (fd && name.includes(fd)) || name.includes(sd) || /[\r\n]/.test(name);
         return needsQuotes ? quoted(name) : name;
      }).join(fd));
   }

   for (const row of rows) {
      lines.push(Object.values(row).map(col => {
         if (typeof col === 'string') return quoted(col);
         if (col instanceof Date) return quoted(formatDateTime(col, 'YYYY-MM-DD HH:mm:ss'));
         if (col instanceof Buffer) return col.toString('base64');
         if (col instanceof Uint8Array) return Buffer.from(col).toString('base64');
         if (col !== null && typeof col === 'object') return quoted(JSON.stringify(col, nonFiniteAsText)); // JSON and array columns
         return plainNumber(col);
      }).join(fd));
   }
   return lines;
};

/** The line terminator chosen in the dialog, typed with escapes */
export const csvTerminator = (csvOptions: ExportRowsArgs['csvOptions']) =>
   csvOptions.linesTerminator.replaceAll('\\n', '\n').replaceAll('\\r', '\r');

/** Name of the PHP variable */
export const phpVariable = (args: Pick<ExportRowsArgs, 'table' | 'sqlOptions'>) => (args.sqlOptions?.targetTable || args.table).replaceAll('-', '_');

/**
 * Serializes rows in the given format
 */
export const formatRows = (args: ExportRowsArgs): string => {
   switch (args.type) {
      case 'csv': {
         const csvOptions = args.csvOptions || DEFAULT_CSV_OPTIONS;
         return csvLines(args.content, csvOptions, true).join(csvTerminator(csvOptions));
      }
      case 'sql':
         return jsonToSqlInsert({
            json: args.content,
            client: args.client,
            fields: args.fields,
            table: args.sqlOptions?.targetTable || args.table,
            options: args.sqlOptions
         });
      case 'php': {
         const printer = json2php.make({ linebreak: '\n', indent: '\t', shortArraySyntax: true });
         const content = printer(rowsWithJsonValues(args.content, args.fields, args.client));
         return `<?php\n$${phpVariable(args)} = ${content};`;
      }
      case 'json':
         return JSON.stringify(rowsWithNestedJson(args.content, args.fields, args.client), null, 3);
      case 'md':
         return rowsToMarkdown(args.content);
      default:
         return '';
   }
};
