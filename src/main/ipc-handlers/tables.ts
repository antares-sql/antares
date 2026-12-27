import customizations from 'common/customizations';
import { QueryParams } from 'common/interfaces/antares';
import { DataFileParams, ParquetExportParams, RowsExportParams, RowsSource } from 'common/interfaces/dataFiles';
import { DataSummaryParams } from 'common/interfaces/dataSummary';
import { FileImportParams, InsertRowsParams, TableCount, TableCountParams, TableFromImportParams, TableRowsUpdateParams } from 'common/interfaces/tableApis';
import { changesData } from 'common/libs/sqlStatementSummary';
import { uidGen } from 'common/libs/uidGen';
import { ipcMain } from 'electron';
import * as fs from 'fs';

import { ParquetWriteOptions, writeParquet } from '../libs/dataExport/parquetWriter';
import { writeRowsFile } from '../libs/dataExport/rowsWriter';
import { dataFileReader } from '../libs/dataImport/DataFileReader';
import { importFile } from '../libs/dataImport/fileImport';
import { createTableFromImport } from '../libs/dataImport/tableFromFile';
import { DatabaseClient, hasCapability, requireCapability, tableHasTransactions } from '../libs/db/core/contracts';
import { formatValue, rowValueCondition, rowValueLiteral } from '../libs/db/core/formatValue';
import { displayRow, generateRowValues, loadForeignSamples, toSqlRow } from '../libs/fakeRows';
import { validateSender } from '../libs/misc/validateSender';
import { previewRowUpdates, updateTableRows } from '../libs/rowEdits';
import { assertNotBusy, busyEnvelope } from '../libs/tasks/busyGuard';
import { TaskRegistry, taskRegistry } from '../libs/tasks/TaskRegistry';
import { createHandle, IpcMainLike } from './handle';

/** The rows of a table tab, all the pages */
const tableQuery = (client: DatabaseClient, { schema, table, where, sortParams, columns }: Extract<RowsSource, { type: 'table' }>) => {
   const query = client
      .select(...(columns?.length ? columns.map(name => client.dialect.quoteIdentifier(name)) : ['*']))
      .schema(schema)
      .from(table);
   if (sortParams?.field && sortParams.dir) query.orderBy({ [sortParams.field]: sortParams.dir.toUpperCase() });
   if (where?.length) query.where(where as never);
   return query.toSQL();
};

/** Runs a read of all the rows of a tab: in its connection for a query, in one of its own, then closed, for a table */
const runOnSource = async <T>(
   client: DatabaseClient,
   { source, tabUid, schema, autocommit }: DataSummaryParams,
   run: (params: { query: string } & QueryParams) => Promise<T>
) => {
   if (source.type === 'query') {
      if (changesData(source.query, client._client))
         throw new Error('This query changes the data: it is not run again');
      return await run({ query: source.query, tabUid, schema, autocommit });
   }

   try {
      return await run({ query: tableQuery(client, source), tabUid, schema: source.schema });
   }
   finally {
      await client.destroyConnectionToCommit(tabUid);
   }
};

export default (connections: Record<string, DatabaseClient>, ipc: IpcMainLike = ipcMain, tasks: TaskRegistry = taskRegistry) => {
   const handle = createHandle(ipc);

   handle('get-table-columns', async (params) => {
      return await connections[params.uid].getTableColumns(params);
   });

   handle('get-table-data', async ({ uid, schema, table, limit, page, sortParams, where }) => {
      const offset = (page - 1) * limit;
      const query = connections[uid]
         .select('*')
         .schema(schema)
         .from(table)
         .limit(limit)
         .offset(offset);

      if (sortParams && sortParams.field && sortParams.dir)
         query.orderBy({ [sortParams.field]: sortParams.dir.toUpperCase() });

      if (where)
         query.where(where);

      const result = await query.run({ details: true, schema });

      return result;
   });

   handle('get-table-count', async ({ uid, schema, table, isView, where, limit, tabUid }: TableCountParams): Promise<TableCount> => {
      const client = connections[uid];
      const hasRealCount = customizations[client._client].tableRealCount;

      if (limit && !where?.length && (hasRealCount || isView)) {
         const count = await client.getTableApproximateCount({ schema, table });
         return { count, type: hasRealCount ? 'exact' : 'estimate' };
      }

      const matchingRows = client.select(limit ? '1 AS matching_row' : 'COUNT(*) AS matching_rows').schema(schema).from(table);
      if (where?.length) matchingRows.where(where as never);
      // Reading at most limit + 1 rows bounds the query on huge tables
      if (limit) matchingRows.limit(limit + 1);
      const query = matchingRows.toSQL();

      const { rows } = await client.raw(limit ? `SELECT COUNT(*) AS matching_rows FROM (${query}) matching_rows` : query, { schema, tabUid });
      const count = Number(Object.values(rows[0] ?? {})[0] ?? 0);
      if (!limit || count <= limit) return { count, type: 'exact' };

      const estimate = where?.length ? 0 : await client.getTableApproximateCount({ schema, table });
      return estimate > limit ? { count: estimate, type: 'estimate' } : { count: limit, type: 'more' };
   });

   handle('get-table-options', async (params) => {
      return await connections[params.uid].getTableOptions(params);
   });

   /** False when what is written into the table can't be undone (MyISAM) */
   handle('get-table-transactions', async (params: { uid: string; schema: string; table: string }) => {
      return await tableHasTransactions(connections[params.uid], params);
   });

   handle('get-table-indexes', async (params) => {
      const result = await connections[params.uid].getTableIndexes(params);

      return result;
   });

   handle('get-table-checks', async (params) => {
      const result = await requireCapability(connections[params.uid], 'tableCheck').getTableChecks(params);

      return result;
   });

   handle('get-table-ddl', async (params) => {
      const result = await requireCapability(connections[params.uid], 'tableDdl').getTableDll(params);

      return result;
   });

   handle('get-key-usage', async (params) => {
      const result = await connections[params.uid].getKeyUsage(params);

      return result;
   });

   ipc.handle('update-table-cell', async (event, params) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const busy = busyEnvelope(tasks, 'update-table-cell', params);
      if (busy) return busy;

      delete params.row._antares_id;
      const client = connections[params.uid];

      try {
         const { sql: escapedParam, reload: valueReload } = formatValue(client.dialect, params.type, params.content, { readFile: fs.readFileSync });
         let reload = valueReload;
         const id = rowValueLiteral(client.dialect, params.id);

         if (params.primary) { // Single-column key; composite keys use the no-primary path below
            await connections[params.uid]
               .update({ [params.field]: `= ${escapedParam}` })
               .schema(params.schema)
               .from(params.table)
               .where({ [params.primary]: `= ${id}` })
               .limit(1)
               .run();
         }
         else {
            const { orgRow } = params;
            delete orgRow._antares_id;

            reload = true;

            for (const key in orgRow)
               orgRow[key] = rowValueCondition(client.dialect, orgRow[key]);

            await connections[params.uid]
               .schema(params.schema)
               .update({ [params.field]: `= ${escapedParam}` })
               .from(params.table)
               .where(orgRow)
               .limit(1)
               .run();
         }

         return { status: 'success', response: { reload } };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   /** The changed cells of the grid, saved together: all of them or none */
   handle('update-table-rows', async (params: TableRowsUpdateParams) => {
      assertNotBusy(tasks, 'update-table-rows', params);
      return await updateTableRows(connections[params.uid], params, { tabUid: uidGen('T'), readFile: fs.readFileSync });
   });

   handle('preview-table-rows-update', (params: TableRowsUpdateParams) => previewRowUpdates(connections[params.uid], params));

   ipc.handle('delete-table-rows', async (event, params) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const busy = busyEnvelope(tasks, 'delete-table-rows', params);
      if (busy) return busy;

      const { dialect } = connections[params.uid];

      if (params.primary) {
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const idString = params.rows.map((row: Record<string, any>) => {
            const fieldName = Object.keys(row)[0].includes('.') ? `${params.table}.${params.primary}` : params.primary;

            return rowValueLiteral(dialect, row[fieldName]);
         }).join(',');

         try {
            const result: unknown = await connections[params.uid]
               .schema(params.schema)
               .delete(params.table)
               .where({ [params.primary]: `IN (${idString})` })
               .limit(params.rows.length)
               .run();

            return { status: 'success', response: result };
         }
         catch (err) {
            return { status: 'error', response: err.toString() };
         }
      }
      else {
         try {
            for (const row of params.rows) {
               for (const key in row)
                  row[key] = rowValueCondition(dialect, row[key]);

               await connections[params.uid]
                  .schema(params.schema)
                  .delete(params.table)
                  .where(row)
                  .limit(1)
                  .run();
            }

            return { status: 'success', response: [] };
         }
         catch (err) {
            return { status: 'error', response: err.toString() };
         }
      }
   });

   ipc.handle('insert-table-fake-rows', async (event, params: InsertRowsParams) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const busy = busyEnvelope(tasks, 'insert-table-fake-rows', params);
      if (busy) return busy;

      const client = connections[params.uid];

      try {
         const foreignSamples = await loadForeignSamples(client, params.row);
         const rows = (await generateRowValues(params, +params.repeat, foreignSamples))
            .map(values => toSqlRow(client.dialect, params, values, fs.readFileSync));

         await connections[params.uid]
            .schema(params.schema)
            .into(params.table)
            .insert(rows)
            .run();

         return { status: 'success' };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   /** Preview of the insert rows modal: three rows generated like `insert-table-fake-rows`, nothing inserted */
   handle('generate-table-fake-rows', async (params: Omit<InsertRowsParams, 'repeat'>) => {
      const foreignSamples = await loadForeignSamples(connections[params.uid], params.row);
      return (await generateRowValues(params, 3, foreignSamples)).map(displayRow);
   });

   ipc.handle('get-foreign-list', async (event, { uid, schema, table, column, description }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const { dialect } = connections[uid];

      try {
         const query = connections[uid]
            .select(`${dialect.quoteIdentifier(column)} AS foreign_column`)
            .schema(schema)
            .from(table)
            .orderBy('foreign_column ASC');

         if (description)
            query.select(`${dialect.leftText(dialect.quoteIdentifier(description), 20)} AS foreign_description`);

         const results = await query.run<Record<string, string>>();

         const parsedResults: Record<string, string>[] = [];

         for (const row of results.rows) {
            const remappedRow: Record<string, string> = {};

            for (const key in row)
               remappedRow[key.toLowerCase()] = row[key];// Thanks Firebird -.-

            parsedResults.push(remappedRow);
         }

         results.rows = parsedResults;

         return { status: 'success', response: results };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   handle('create-table', async (params) => {
      await connections[params.uid].createTable(params);
   });

   handle('get-data-file-query', ({ uid, ...params }) => requireCapability(connections[uid], 'dataFiles').getDataFileQuery(params));

   handle('preview-data-file', ({ uid, ...params }) => requireCapability(connections[uid], 'dataFiles').previewDataFile(params));

   /**
    * Rows of a file into a table (the other columns as in "Insert rows"): a background task, one import at a time per
    * connection, in a transaction undone at the first error or when cancelled. Resolves to the rows written.
    */
   handle('import-table-file', async ({ taskId, ...params }: FileImportParams & { taskId?: string }) => {
      assertNotBusy(tasks, 'import-table-file', params);
      if (tasks.runningImport(params.uid)) throw new Error('An import is already running on this connection');

      const { uid, schema, table } = params;
      const controller = new AbortController();
      const { id } = tasks.start({
         id: taskId,
         kind: 'import-file',
         uid,
         schema,
         tables: [table],
         file: params.file.file,
         busy: [{ uid, schema, table, use: 'import-table' }]
      }, { cancel: () => controller.abort() });

      try {
         const rows = await importFile(connections[uid], params, {
            reader: dataFileReader,
            tabUid: `import-${id}`,
            signal: controller.signal,
            onProgress: progress => tasks.progress(id, progress)
         });
         tasks.finish(id, 'completed');
         return rows;
      }
      catch (err) {
         const cancelled = controller.signal.aborted;
         tasks.finish(id, cancelled ? 'cancelled' : 'error', cancelled ? undefined : err.message ?? String(err));
         throw err;
      }
   });

   /** A new table with the columns of a file, then its rows: dropped if they can't all be written */
   handle('create-table-from-import', async ({ taskId, ...params }: TableFromImportParams & { taskId?: string }) => {
      if (tasks.runningImport(params.uid)) throw new Error('An import is already running on this connection');

      const { uid, schema, table } = params;
      const controller = new AbortController();
      const { id } = tasks.start({
         id: taskId,
         kind: 'import-file',
         uid,
         schema,
         tables: [table],
         file: params.file.file,
         busy: [{ uid, schema, table, use: 'import-table' }]
      }, { cancel: () => controller.abort() });

      try {
         const rows = await createTableFromImport(connections[uid], params, {
            reader: dataFileReader,
            tabUid: `import-${id}`,
            signal: controller.signal,
            onProgress: progress => tasks.progress(id, progress)
         });
         tasks.finish(id, 'completed');
         return rows;
      }
      catch (err) {
         const cancelled = controller.signal.aborted;
         tasks.finish(id, cancelled ? 'cancelled' : 'error', cancelled ? undefined : err.message ?? String(err));
         throw err;
      }
   });

   /** Longest value of each column of a file to import, to size the columns of a new table */
   handle('measure-import-file', (params: DataFileParams) => dataFileReader.textLengths(params));

   /** Files to import: read apart from the connection, the same way for every engine */
   handle('preview-import-file', (params: DataFileParams) => dataFileReader.preview(params));

   handle('create-table-from-file', async ({ uid, ...params }) => {
      await requireCapability(connections[uid], 'dataFiles').createTableFromFile(params);
   });

   /**
    * Rows of a tab written to a file as a background task: in the list of the tasks, cancelled from there by killing
    * the query of its tab (and between two blocks)
    */
   const exportTask = async (
      kind: 'parquet-export' | 'export-rows',
      { uid, file, overwrite, source, tabUid, schema, autocommit, taskId }: ParquetExportParams & { uid: string; taskId?: string },
      write: (params: { query: string } & QueryParams, options: ParquetWriteOptions) => Promise<number>
   ) => {
      const client = connections[uid];
      if (!overwrite && fs.existsSync(file)) throw new Error(`The file "${file}" already exists`);

      const table = source.type === 'table' ? source : null;
      let cancelled = false;
      const { id } = tasks.start({
         id: taskId,
         kind,
         uid,
         schema: table?.schema ?? schema,
         tables: table ? [table.table] : undefined,
         file,
         tabTransaction: autocommit === false,
         busy: table ? [{ uid, schema: table.schema, table: table.table, use: 'export' }] : []
      }, {
         cancel: () => {
            cancelled = true;
            if (hasCapability(client, 'cancelQueries')) client.killTabQuery(tabUid).catch((): null => null);
         }
      });

      try {
         const rows = await runOnSource(client, { source, tabUid, schema, autocommit }, params => write(params, {
            onRows: rows => tasks.progress(id, { rows }),
            isCancelled: () => cancelled
         }));
         tasks.progress(id, { rows });
         tasks.finish(id, 'completed');
         return rows;
      }
      catch (err) {
         tasks.finish(id, cancelled ? 'cancelled' : 'error', cancelled ? undefined : String(err));
         throw err;
      }
   };

   handle('export-parquet', (params: ParquetExportParams & { uid: string; taskId?: string }) => {
      const client = connections[params.uid];
      // DuckDB writes the file by itself; the other engines give the rows in blocks to a DuckDB of its own
      if (hasCapability(client, 'parquetExport'))
         return exportTask('parquet-export', params, query => client.exportParquet({ ...query, file: params.file }));
      const streaming = requireCapability(client, 'streamRows');
      return exportTask('parquet-export', params, (query, options) => writeParquet(streaming.streamRows(query), params.file, options));
   });

   /** All the rows, not only the ones in the grid, in the formats the grid writes */
   handle('export-rows', (params: RowsExportParams & { uid: string; taskId?: string }) => {
      const client = requireCapability(connections[params.uid], 'streamRows');
      const format = { type: params.format, table: params.table, client: client._client, csvOptions: params.csvOptions, sqlOptions: params.sqlOptions, omitColumns: params.omitColumns };
      return exportTask('export-rows', params, (query, options) => writeRowsFile(client.streamRows(query), params.file, format, options));
   });

   /** The query of a table tab, to go on writing it in a query tab: not run */
   handle('get-rows-query', ({ uid, source }: { uid: string; source: Extract<RowsSource, { type: 'table' }> }) => tableQuery(connections[uid], source).trim());

   handle('get-data-summary', async ({ uid, ...params }: DataSummaryParams & { uid: string }) => {
      const client = requireCapability(connections[uid], 'dataSummary');
      return await runOnSource(client, params, query => client.getDataSummary(query));
   });

   handle('alter-table', async (params) => {
      assertNotBusy(tasks, 'alter-table', params);
      await connections[params.uid].alterTable(params);
   });

   handle('duplicate-table', async (params) => {
      await connections[params.uid].duplicateTable(params);
   });

   handle('truncate-table', async (params) => {
      assertNotBusy(tasks, 'truncate-table', params);
      await connections[params.uid].truncateTable(params);
   });

   handle('drop-table', async (params) => {
      assertNotBusy(tasks, 'drop-table', params);
      await connections[params.uid].dropTable(params);
   });
};
