import { resolveCustomizations } from 'common/customizations/resolve';
import { AlterTableParams, SchemaInfos, TableForeign } from 'common/interfaces/antares';
import { ConvertedForeign, ConvertedTable, ModelTable } from 'common/interfaces/conversion';
import { DataCopyTaskData } from 'common/interfaces/copy';
import { sortByReferences } from 'common/libs/conversion/foreignKeys';
import { maskErrorValues } from 'common/libs/maskErrorValues';
import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';

import type { CopyClients } from '../copy/SchemaCopy';
import { insertRows, refusedRow } from '../dataImport/blockInsert';
import { DatabaseClient, hasCapability } from '../db/core/contracts';
import type { IndexRow, SchemaReader } from '../db/core/SchemaReader';
import type { SchemaWriter } from '../db/core/SchemaWriter';
import type { SqlExporter } from '../exporters/sql/SqlExporter';
import { UndoError } from '../importers/sql/ScriptImporter';

/** An INSERT has at most this length, or the rows of `SchemaWriter.blockRows` */
const BLOCK_LENGTH = 1024 * 1024;
/** Blocks in a transaction, where the copy is not only one: the log of the server doesn't grow with the table */
const COMMIT_BLOCKS = 100;

const BLOCK_SAVEPOINT = 'antares_block';
const DUPLICATE = /duplicate|unique/i;

class CancelledError extends Error {}

const messageOf = (error: unknown) => maskErrorValues(error instanceof Error ? error.message : String(error));

const described = (error: unknown, what: string) => {
   if (error instanceof CancelledError) return error;
   const message = messageOf(error);
   // The most common reason why the rows of a key are not unique anymore
   const hint = DUPLICATE.test(message)
      ? '. Two texts that differ in the source can be the same here, where capital letters, accents or final spaces don\'t count: it depends on the collation'
      : '';
   return new Error(`${what}: ${message}${hint}`);
};

/**
 * Copy of the tables of a schema to another engine, once converted (common/libs/conversion): tables, rows, indexes and
 * foreign keys. The first error stops it, and what was created is removed.
 *
 * Events: `progress` (ExportState).
 */
export class DataCopy extends EventEmitter {
   private readonly _tabUid = `copy-${randomUUID()}`;
   private readonly _target: DatabaseClient;
   private readonly _reader: SchemaReader;
   private readonly _writer: SchemaWriter;
   private _session?: SqlExporter;
   private _isCancelled = false;
   private _isReady = false;
   private readonly _created = { tables: [] as string[], foreigns: [] as { table: string; name: string }[], sequences: [] as string[] };

   constructor (private readonly _clients: CopyClients, private readonly _data: DataCopyTaskData['conversion']) {
      super();
      const { source, target } = _clients;
      const { conversion } = resolveCustomizations(target.client._client, target.client.serverVersion?.number);
      this._target = target.client;
      this._reader = source.engine.createSchemaReader(source.client);
      this._writer = target.engine.createSchemaWriter({
         client: target.client._client,
         dialect: target.client.dialect,
         schema: _data.targetSchema,
         rules: conversion,
         tables: _data.tables,
         collation: _data.collation
      });
   }

   // Statements: all on one connection of its own

   private _stopIfCancelled () {
      if (this._isCancelled) throw new CancelledError('Copy cancelled');
   }

   private async _raw<T> (sql: string): Promise<T[]> {
      this._stopIfCancelled();
      const { rows } = await this._target.raw<{ rows: T[] }>(sql, { tabUid: this._tabUid, autocommit: false, split: false });
      return rows ?? [];
   }

   private async _prepare () {
      if (this._isReady) return;
      this._isReady = true; // A commit can close the connection
      for (const sql of this._writer.session()) await this._raw(sql);
   }

   private async _query<T = unknown> (sql: string): Promise<T[]> {
      await this._prepare();
      return await this._raw<T>(sql);
   }

   private async _commit () {
      if (this._writer.isAtomic) return;
      await this._target.commitTab(this._tabUid);
      this._isReady = false;
   }

   // Structure

   private async _dropReplaced () {
      const { replaced, replacedSequences } = this._data;
      if (!replaced.length) return;
      const { inlineForeignKeys } = this._options;

      if (!inlineForeignKeys) {
         for (const { name, foreigns } of replaced)
            for (const foreign of foreigns) await this._query(this._writer.dropForeign(name, foreign.name));
         await this._commit();
      }
      // Where the foreign keys can't be removed, the tables with them go first
      const references = replaced.flatMap(({ name, foreigns }) => foreigns.map(({ refTable }) => ({ table: name, refTable })));
      for (const { name } of sortByReferences(replaced, references).sorted.reverse()) {
         await this._query(this._writer.dropTable(name));
         if (this._writer.isTableByTable) await this._commit();
      }
      for (const name of replacedSequences) await this._query(this._writer.dropSequence(name));
      await this._commit();
   }

   private get _options () {
      const { client } = this._clients.target;
      return resolveCustomizations(client._client, client.serverVersion?.number).conversion;
   }

   private async _createTable (table: ConvertedTable) {
      try {
         await this._query(this._writer.createTable(table));
         this._created.tables.push(table.name);
         for (const sql of this._writer.comments(table)) await this._query(sql);
      }
      catch (err) {
         throw described(err, `Table "${table.name}"`);
      }
   }

   private async _addNumbering (table: ConvertedTable, takenNames: Set<string>) {
      const sql = this._writer.last(table);
      if (!sql) return;
      const [{ last }] = await this._query<{ last: unknown }>(sql);
      const top = last === null || last === undefined ? null : String(last);
      for (const { sql, sequence } of this._writer.numbering(table, top, name => !takenNames.has(name.toLowerCase()))) {
         await this._query(sql);
         if (!sequence) continue;
         takenNames.add(sequence.toLowerCase());
         this._created.sequences.push(sequence);
      }
   }

   /** Foreign keys of a table to itself, where it has to be created again with them */
   private async _addSelfReferences (table: ConvertedTable, foreigns: ConvertedForeign[]) {
      const ref = { schema: this._data.targetSchema, table: table.name };
      const none = { additions: [] as never[], changes: [] as never[], deletions: [] as never[] };
      const added = foreigns.flatMap(foreign => foreign.columns.map((field, i) => ({
         constraintName: foreign.name,
         field,
         table: table.name,
         schema: ref.schema,
         refSchema: ref.schema,
         refTable: foreign.refTable,
         refField: foreign.refColumns[i],
         onUpdate: foreign.onUpdate,
         onDelete: foreign.onDelete
      }) as unknown as TableForeign));

      const fields = await this._target.getTableColumns(ref);
      const indexes = groupIndexes(await this._target.getTableIndexes(ref) as IndexRow[]);
      const current = await this._target.getKeyUsage(ref) as TableForeign[];
      await this._target.alterTable({
         ...ref,
         ...none,
         tableStructure: { name: table.name, fields, indexes, foreigns: [...current, ...added] },
         indexChanges: none,
         foreignChanges: { ...none, additions: added },
         checkChanges: none,
         options: {}
      } as unknown as AlterTableParams);
   }

   // Rows

   private async _openSession () {
      const { source } = this._clients;
      const empty = { excludedTables: [] as string[], missingTables: [] as string[], existingObjects: [] as string[], replacedObjects: [] as string[] };
      this._session = source.engine.createExporter(source.client, [], {
         schema: this._data.schema,
         tables: [],
         includes: {},
         outputFormat: 'sql',
         sqlInsertAfter: 1,
         sqlInsertDivider: 'rows',
         copy: {
            ...empty,
            output: new PassThrough(),
            mergedTables: this._data.model.filter(({ partitions }) => partitions?.length).map(({ name }) => name),
            onWarning: () => null
         }
      }) as unknown as SqlExporter;
      if (!source.client.serverVersion) await source.client.loadServerVersion();
      await this._session.prepare();
   }

   private async _writeBlock (table: ConvertedTable, rows: string[], written: number) {
      const insert = (rows: string[]) => {
         this._stopIfCancelled();
         return insertRows(this._target, this._tabUid, rows, rows => this._writer.insert(table, rows));
      };
      const { isAtomic } = this._writer;
      await this._prepare();
      if (isAtomic) await this._raw(`SAVEPOINT ${BLOCK_SAVEPOINT}`);
      try {
         await insert(rows);
         if (isAtomic) await this._raw(`RELEASE SAVEPOINT ${BLOCK_SAVEPOINT}`);
      }
      catch (err) {
         this._stopIfCancelled();
         if (isAtomic) await this._raw(`ROLLBACK TO SAVEPOINT ${BLOCK_SAVEPOINT}`);
         else {
            await this._target.rollbackTab(this._tabUid);
            this._isReady = false;
            await this._prepare();
         }
         const refused = await refusedRow(rows, insert);
         this._stopIfCancelled();
         throw described(err, refused === null
            ? `Table "${table.source}", rows ${written + 1}–${written + rows.length}`
            : `Table "${table.source}", row ${written + refused + 1}`);
      }
   }

   private async _copyRows (model: ModelTable, table: ConvertedTable, onWritten: (rows: number) => void) {
      const columns = table.columns.map(({ source }) => model.columns.find(({ name }) => name === source));
      const writers = table.columns.map(column => this._writer.valueWriter(column));
      // Names no column has: the exporter must not convert the values by itself
      const selected = columns.map((column, i) => ({ name: `\0${i}`, select: this._reader.select(column), format: String }));

      let block: string[] = [];
      let length = 0;
      let written = 0;
      let blocks = 0;
      const flush = async () => {
         if (!block.length) return;
         await this._writeBlock(table, block, written);
         written += block.length;
         onWritten(written);
         block = [];
         length = 0;
         if (++blocks % COMMIT_BLOCKS === 0) await this._commit();
      };

      for await (const row of this._session.streamRows(model.name, selected)) {
         this._stopIfCancelled();
         const values = writers.map((write, i) => {
            try {
               return write(this._reader.value(columns[i], row[i]));
            }
            catch (err) {
               throw described(err, `Table "${table.source}", row ${written + block.length + 1}, column "${table.columns[i].source}"`);
            }
         });
         const sql = `(${values.join(', ')})`;
         if (length && length + sql.length > BLOCK_LENGTH) await flush();
         block.push(sql);
         length += sql.length;
         if (block.length >= this._writer.blockRows) await flush();
      }
      await flush();

      const [{ total }] = await this._query<{ total: unknown }>(this._writer.count(table));
      if (Number(total) !== written) throw new Error(`Table "${table.source}": ${written} rows read, ${total} written`);
   }

   /** Rows to copy, for the progress: far quicker than reading them */
   private async _countRows () {
      const { model, tables, emptyTables, schema } = this._data;
      let total = 0;
      for (const { source } of tables) {
         this._stopIfCancelled();
         const { partitions } = model.find(({ name }) => name === source);
         if (!emptyTables.includes(source)) total += await this._reader.countRows({ schema, table: source, isPartitioned: !!partitions?.length });
      }
      return total;
   }

   // Run

   private async _copy () {
      const { model, tables, targetSchema } = this._data;
      const { isTableByTable } = this._writer;
      this.emit('progress', { totalItems: tables.length, currentItemIndex: 0, op: 'FETCH', currentItem: tables[0]?.source });
      const totalRows = await this._countRows();
      // A table counts as a row more: the ones without rows move on too
      const totalItems = totalRows + tables.length;
      let rows = 0;
      const progress = (done: number, op: string, currentItem?: string) =>
         this.emit('progress', { totalItems, currentItemIndex: Math.min(done, totalItems), currentItem, op, rows });

      await this._openSession();
      await this._dropReplaced();
      const taken = await this._clients.target.engine.createSchemaReader(this._target).getTakenNames(targetSchema);
      const takenNames = new Set([...taken.map(({ name }) => name), ...tables.map(({ name }) => name)].map(name => name.toLowerCase()));

      if (!isTableByTable) {
         for (const table of tables) await this._createTable(table);
         await this._commit();
      }

      for (const [i, table] of tables.entries()) {
         progress(rows + i, 'WRITE', table.source);
         if (isTableByTable) {
            await this._createTable(table);
            await this._commit();
         }
         if (!this._data.emptyTables.includes(table.source)) {
            const before = rows;
            await this._copyRows(model.find(({ name }) => name === table.source), table, written => {
               rows = before + written;
               progress(rows + i, 'WRITE', table.source);
            });
         }
         await this._commit();
         await this._addNumbering(table, takenNames);
         await this._commit();

         const later = table.foreigns.filter(foreign => this._writer.isAddedLater(table, foreign));
         if (later.length) {
            await this._addSelfReferences(table, later).catch(err => {
               throw described(err, `Foreign key "${later[0].name}" of the table "${table.name}"`);
            });
         }
      }

      for (const table of tables) {
         progress(totalItems, 'PROCESSING', table.source);
         for (const { name, sql } of this._writer.createIndexes(table)) {
            await this._query(sql).catch(err => {
               throw described(err, `Index "${name}" of the table "${table.name}"`);
            });
         }
      }
      await this._commit();

      for (const table of tables) {
         if (!this._options.inlineForeignKeys) {
            for (const foreign of table.foreigns) {
               await this._query(this._writer.addForeign(table, foreign)).catch(err => {
                  throw described(err, `Foreign key "${foreign.name}" of the table "${table.name}"`);
               });
               this._created.foreigns.push({ table: table.name, name: foreign.name });
            }
         }
         const check = this._writer.checkForeigns(table);
         const violations = check ? await this._query<{ parent: string }>(check) : [];
         if (violations.length) throw new Error(`Table "${table.source}": ${violations.length} rows refer to rows of "${violations[0].parent}" that don't exist`);
      }
      this._stopIfCancelled();
      progress(totalItems, 'FINISHING');
      await this._target.commitTab(this._tabUid);
   }

   /** Removes what was created, in reverse. Answers with what is still there */
   private async _undo (): Promise<string[]> {
      await this._target.rollbackTab(this._tabUid).catch((): null => null);
      if (this._writer.isAtomic) return [];

      const { tables, foreigns, sequences } = this._created;
      const run = (sql: string) => this._target.raw(sql, { split: false });
      const left: string[] = [];
      const structure = await this._target.getStructure(new Set([this._data.targetSchema])).catch((): null => null) as SchemaInfos[] | null;
      const existing = structure?.find(({ name }) => name === this._data.targetSchema)?.tables.map(({ name }) => name);

      for (const { table, name } of [...foreigns].reverse()) await run(this._writer.dropForeign(table, name)).catch((): null => null);
      for (const name of [...tables].reverse()) {
         if (existing && !existing.includes(name)) continue; // Undone with its transaction
         await run(this._writer.dropTable(name)).catch(() => left.push(name));
      }
      for (const name of [...sequences].reverse()) await run(this._writer.dropSequence(name)).catch((): null => null);
      return left;
   }

   /** Ends when nothing is running anymore: with the reason if it failed, or if something of a cancelled copy is left */
   async run (): Promise<{ cancelled: boolean }> {
      let failure: Error | undefined;
      try {
         await this._copy();
      }
      catch (err) {
         failure = err instanceof Error ? err : new Error(String(err));
      }

      try {
         await this._session?.cleanup().catch((): null => null);
         if (!failure) return { cancelled: false };
         const left = await this._undo();
         const reason = this._isCancelled ? undefined : new Error(messageOf(failure));
         if (left.length) throw new UndoError(reason, left);
         if (reason) throw reason;
         return { cancelled: true };
      }
      finally {
         await this._target.destroyConnectionToCommit(this._tabUid);
      }
   }

   /** Stops the statement in progress too, where the engine can */
   cancel () {
      this._isCancelled = true;
      if (hasCapability(this._target, 'cancelQueries')) Promise.resolve(this._target.killTabQuery(this._tabUid)).catch((): null => null);
   }
}

/** Rows of `getTableIndexes()`, one for each column, as the table designer has them */
function groupIndexes (rows: IndexRow[]) {
   const indexes = new Map<string, { name: string; type: string; fields: string[] }>();
   for (const { name, column, type } of rows) {
      const index = indexes.get(name) ?? { name, type, fields: [] };
      index.fields.push(column);
      indexes.set(name, index);
   }
   return [...indexes.values()];
}
