import { ConvertedTable } from 'common/interfaces/conversion';
import { DataCopyTaskData } from 'common/interfaces/copy';
import { maskErrorValues } from 'common/libs/maskErrorValues';
import { PassThrough } from 'stream';

import type { DatabaseClient } from '../db/core/contracts';
import type { SchemaReader } from '../db/core/SchemaReader';
import type { SchemaWriter } from '../db/core/SchemaWriter';
import type { Engine } from '../db/EngineRegistry';
import type { SqlExporter } from '../exporters/sql/SqlExporter';

/** Tables converted for another engine, with what is needed to read them */
export type ConvertedData = Pick<DataCopyTaskData['conversion'], 'schema' | 'model' | 'tables' | 'emptyTables'>;

const DUPLICATE = /duplicate|unique/i;

export const messageOf = (error: unknown) => maskErrorValues(error instanceof Error ? error.message : String(error));

/** An error with its place, and without values of the rows */
export const describedError = (error: unknown, what: string) => {
   const message = messageOf(error);
   // The most common reason why the rows of a key are not unique anymore
   const hint = DUPLICATE.test(message)
      ? '. Two texts that differ in the source can be the same here, where capital letters, accents or final spaces don\'t count: it depends on the collation'
      : '';
   return new Error(`${what}: ${message}${hint}`);
};

/** Rows of the source, as SQL values of the destination: for a copy and for a file */
export class ConvertedRows {
   private readonly _reader: SchemaReader;
   private _session?: SqlExporter;

   constructor (private readonly _client: DatabaseClient, private readonly _engine: Engine, private readonly _writer: SchemaWriter, private readonly _data: ConvertedData) {
      this._reader = _engine.createSchemaReader(_client);
   }

   /** Exporter of the source, on a connection of its own: only its rows are used */
   async open (): Promise<SqlExporter> {
      this._session = this._engine.createExporter(this._client, [], {
         schema: this._data.schema,
         tables: [],
         includes: {},
         outputFormat: 'sql',
         sqlInsertAfter: 1,
         sqlInsertDivider: 'rows',
         copy: {
            excludedTables: [],
            missingTables: [],
            existingObjects: [],
            replacedObjects: [],
            output: new PassThrough(),
            mergedTables: this._data.model.filter(({ partitions }) => partitions?.length).map(({ name }) => name),
            onWarning: () => null
         }
      }) as unknown as SqlExporter;
      if (!this._client.serverVersion) await this._client.loadServerVersion();
      await this._session.prepare();
      return this._session;
   }

   async close () {
      await this._session?.cleanup().catch((): null => null);
   }

   private _model (table: ConvertedTable) {
      return this._data.model.find(({ name }) => name === table.source);
   }

   hasRows (table: ConvertedTable) {
      return !this._data.emptyTables.includes(table.source);
   }

   /** Rows to read, for the progress: far quicker than reading them. `beforeEach` can stop it */
   async count (beforeEach: () => void) {
      let total = 0;
      for (const table of this._data.tables.filter(table => this.hasRows(table))) {
         beforeEach();
         total += await this._reader.countRows({ schema: this._data.schema, table: table.source, isPartitioned: !!this._model(table).partitions?.length });
      }
      return total;
   }

   /** The SQL of the values of each row, in the order of the columns */
   async * read (table: ConvertedTable): AsyncGenerator<string[]> {
      const model = this._model(table);
      const columns = table.columns.map(({ source }) => model.columns.find(({ name }) => name === source));
      const writers = table.columns.map(column => this._writer.valueWriter(column));
      // Names no column has: the exporter must not convert the values by itself
      const selected = columns.map((column, i) => ({ name: `\0${i}`, select: this._reader.select(column), format: String }));

      let rows = 0;
      for await (const row of this._session.streamRows(model.name, selected)) {
         rows++;
         yield writers.map((write, i) => {
            try {
               return write(this._reader.value(columns[i], row[i]));
            }
            catch (err) {
               throw describedError(err, `Table "${table.source}", row ${rows}, column "${table.columns[i].source}"`);
            }
         });
      }
   }
}
