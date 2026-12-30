import { ClientCode } from 'common/interfaces/antares';
import { rowsWithJsonValues, rowsWithNestedJson } from 'common/libs/exactJson';
import { csvLines, csvTerminator, DEFAULT_CSV_OPTIONS, ExportFormat, ExportRowsArgs, formatRows, markdownHead, MarkdownLayout, markdownLayout, markdownLines, phpVariable } from 'common/libs/exportRows';
import * as json2php from 'json2php';

import { RowsBatch } from '../db/core/contracts';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';

export interface RowsFormatOptions {
   type: ExportFormat;
   table: string;
   client: ClientCode;
   csvOptions?: ExportRowsArgs['csvOptions'];
   sqlOptions?: ExportRowsArgs['sqlOptions'];
   /** Positions of the columns left out */
   omitColumns?: number[];
}

/**
 * The text of a file of rows, block by block, as the grid writes the rows it shows (common/libs/exportRows.ts):
 * the same output for the same rows, without holding all of them. Markdown takes the widths of its columns from the
 * first block.
 */
export async function * formatBatches (batches: AsyncIterable<RowsBatch>, options: RowsFormatOptions): AsyncGenerator<string> {
   const csvOptions = options.csvOptions || DEFAULT_CSV_OPTIONS;
   const printer = json2php.make({ linebreak: '\n', indent: '\t', shortArraySyntax: true });
   let aliases: string[] = null;
   let fields: ExportRowsArgs['fields'] = null;
   let layout: MarkdownLayout = null;
   let written = 0;

   for await (const batch of batches) {
      aliases ??= uniqueColumnNames(batch.fields.map(field => field.name));
      fields ??= Object.fromEntries(batch.fields.map((field, i) => [aliases[i], { type: field.type, datePrecision: field.length }]));
      if (!batch.rows.length) continue;
      const rows = arrayRowsToObjects(batch.rows, aliases);
      for (const position of options.omitColumns ?? [])
         for (const row of rows) delete row[aliases[position]];
      const first = written === 0;

      switch (options.type) {
         case 'csv':
            yield (first ? '' : csvTerminator(csvOptions)) + csvLines(rows, csvOptions, first).join(csvTerminator(csvOptions));
            break;
         case 'json':
            yield (first ? '[' : ',') + rowsWithNestedJson(rows, fields, options.client).map(row => `\n   ${JSON.stringify(row, null, 3).replace(/\n/g, '\n   ')}`).join(',');
            break;
         case 'php':
            yield (first ? `<?php\n$${phpVariable(options)} = [\n\t` : ',\n\t') + rowsWithJsonValues(rows, fields, options.client).map(row => printer(row).replace(/\n/g, '\n\t')).join(',\n\t');
            break;
         case 'sql':
            yield (first ? '' : '\n') + formatRows({ type: 'sql', content: rows, table: options.table, client: options.client, fields, sqlOptions: options.sqlOptions });
            break;
         case 'md':
            layout ??= markdownLayout(rows);
            yield [...(first ? markdownHead(layout) : ['']), ...markdownLines(layout, rows)].join('\n');
            break;
      }
      written += rows.length;
   }

   // The endings, or what the grid writes for no rows
   if (options.type === 'json') yield written ? '\n]' : '[]';
   else if (options.type === 'php') yield written ? '\n];' : formatRows({ type: 'php', content: [], table: options.table, sqlOptions: options.sqlOptions });
}
