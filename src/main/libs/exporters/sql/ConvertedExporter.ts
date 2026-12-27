import { resolveCustomizations } from 'common/customizations/resolve';
import { ConvertedTable } from 'common/interfaces/conversion';
import { ExportOptions } from 'common/interfaces/exporter';
import { clientNames } from 'common/libs/clientNames';
import { formatDateTime } from 'common/libs/dates';

import type { CopyClients } from '../../copy/SchemaCopy';
import { ConvertedRows } from '../../dataCopy/ConvertedRows';
import { ParentsFirst } from '../../dataCopy/ParentsFirst';
import type { SchemaWriter } from '../../db/core/SchemaWriter';
import type { ScriptEngine } from '../../db/EngineRegistry';
import { BaseExporter } from '../BaseExporter';

/** An INSERT has at most this length, or the rows of `SchemaWriter.blockRows` */
const BLOCK_LENGTH = 1024 * 1024;

/**
 * SQL file for another engine: the tables of a copy (DataCopy), in the same order and with the same statements, written
 * in place of being run. The destination is not needed, nor its driver.
 */
export class ConvertedExporter extends BaseExporter {
   /** Without its last statements a file looks complete, and is not */
   protected readonly _isWhole = true;
   private readonly _writer: SchemaWriter;
   private readonly _rows: ConvertedRows;

   constructor (source: CopyClients['source'], target: ScriptEngine, options: ExportOptions) {
      super(options.tables, options);
      const { client, version, model, tables, emptyTables } = options.conversion;
      const { conversion: rules } = resolveCustomizations(client, version);
      this._writer = target.createSchemaWriter({
         client,
         dialect: target.createDialect(client),
         schema: options.targetSchema || options.schema,
         isScript: true,
         rules,
         tables
      });
      this._rows = new ConvertedRows(source.client, source.engine, this._writer, { schema: options.schema, model, tables, emptyTables });
   }

   private async _write (statements: string[]) {
      for (const sql of statements) await this.writeString(`${sql}${this._writer.terminator}`);
   }

   /** The one of the standard: the source can have another */
   private _comment (text: string) {
      return text.split('\n').map(line => `-- ${line}`.trimEnd()).join('\n');
   }

   private async _writeTitle (text: string) {
      await this.writeString(`${this._comment(`${text}\n------------------------------------------------------------`)}\n\n`);
   }

   /** Writes the rows. Answers with the highest number of the numbered column */
   private async _writeRows (table: ConvertedTable, onRow: () => void): Promise<bigint | null> {
      const { sqlInsertAfter, sqlInsertDivider } = this._options;
      const size = Math.max(1, Number(sqlInsertAfter) || 1);
      const maxRows = sqlInsertDivider === 'rows' ? Math.min(size, this._writer.blockRows) : this._writer.blockRows;
      const maxLength = sqlInsertDivider === 'bytes' ? size * 1024 : BLOCK_LENGTH;
      const numbered = table.columns.findIndex(({ autoIncrement }) => autoIncrement);
      const order = this._writer.needsParentsFirst(table) ? new ParentsFirst(table) : null;

      let last: bigint | null = null;
      let block: string[] = [];
      let length = 0;
      const flush = async () => {
         if (block.length) await this.writeString(this._writer.scriptInsert(table, block));
         block = [];
         length = 0;
         order?.onStatementEnd();
      };

      const rows = this._rows.read(table);
      for await (const values of order ? order.sort(rows) : rows) {
         if (this.isCancelled) return null; // Leaving the loop closes the stream
         if (!values) {
            await flush();
            continue;
         }
         if (numbered !== -1 && values[numbered] !== 'NULL') {
            const number = BigInt(values[numbered]);
            if (last === null || number > last) last = number;
         }
         const row = `(${values.join(', ')})`;
         block.push(row);
         length += row.length;
         onRow();
         if (block.length >= maxRows || length >= maxLength) await flush();
      }
      await flush();
      return last;
   }

   async dump () {
      try {
         await this._dump();
      }
      catch (err) {
         // Stopped by the user, or by an error of the file already told
         if (!this.isCancelled) throw err;
      }
   }

   private async _dump () {
      const { tables, client, version } = this._options.conversion;
      const { conversion: { inlineForeignKeys }, exportTargetSchema, minSupportedRelease } = resolveCustomizations(client, version);
      const { isTableByTable } = this._writer;
      const stopIfCancelled = () => {
         if (this.isCancelled) throw new Error('Export cancelled');
      };

      this.emitUpdate({ totalItems: tables.length, currentItemIndex: 0, op: 'FETCH', currentItem: tables[0]?.source });
      const session = await this._rows.open();
      const totalRows = await this._rows.count(stopIfCancelled);
      // A table counts as a row more: the ones without rows move on too
      const totalItems = totalRows + tables.length;
      let rows = 0;
      let updatedAt = 0;
      const progress = (done: number, op: string, currentItem?: string) => {
         updatedAt = Date.now();
         this.emitUpdate({ totalItems, currentItemIndex: Math.min(done, totalItems), currentItem, op, rows });
      };

      const engine = `${clientNames.get(client)}${version ? ` ${minSupportedRelease ?? version} and later` : ''}`;
      await this.writeString(`${this._comment(await session.getTitle([`Converted for: ${engine}`, this._writer.scriptNote].filter(Boolean)))}\n\n\n`);
      await this.writeString(`${this._writer.scriptStart(this._options.includeSchema ?? !!exportTargetSchema)}\n\n`);

      const dropped = tables.filter(({ source }) => this._options.tables.some(({ table, includeDropStatement }) => table === source && includeDropStatement));
      if (dropped.length) await this.writeString(`${this._writer.scriptDrop(dropped)}\n\n`);

      const takenNames = new Set(tables.map(({ name }) => name.toLowerCase()));
      const structure = async (table: ConvertedTable) => {
         await this._writeTitle(`Structure of table ${table.name}`);
         await this._write([this._writer.createTable(table), ...this._writer.comments(table)]);
         await this.writeString('\n\n');
      };
      if (!isTableByTable) for (const table of tables) await structure(table);

      for (const [i, table] of tables.entries()) {
         stopIfCancelled();
         progress(rows + i, 'WRITE', table.source);
         if (isTableByTable) await structure(table);

         let last: bigint | null = null;
         if (this._rows.hasRows(table)) {
            await this._writeTitle(`Rows of table ${table.name}`);
            last = await this._writeRows(table, () => {
               rows++;
               if (rows % 100 === 0 && Date.now() - updatedAt > 200) progress(rows + i, 'WRITE', table.source);
            });
            stopIfCancelled();
            await this.writeString(this._writer.scriptAfterRows());
         }
         for (const { sql, sequence } of this._writer.numbering(table, last === null ? null : String(last), name => !takenNames.has(name.toLowerCase()))) {
            await this._write([sql]);
            if (sequence) takenNames.add(sequence.toLowerCase());
         }
         await this.writeString('\n\n');
      }

      progress(totalItems, 'PROCESSING', tables.at(-1)?.source);
      const indexes = tables.flatMap(table => this._writer.createIndexes(table).map(({ sql }) => sql));
      const foreigns = inlineForeignKeys ? [] : tables.flatMap(table => table.foreigns.map(foreign => this._writer.addForeign(table, foreign)));
      for (const [title, statements] of [['Indexes', indexes], ['Foreign keys', foreigns]] as [string, string[]][]) {
         if (!statements.length) continue;
         await this._writeTitle(title);
         await this._write(statements);
         await this.writeString('\n\n');
      }

      const end = this._writer.scriptEnd();
      if (end) await this.writeString(`${end}\n`);
      await this.writeString(`${this._comment(`Dump completed on ${formatDateTime(new Date())}`)}\n`);
   }

   async cleanup () {
      await this._rows.close();
   }
}
