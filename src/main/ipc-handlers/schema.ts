import customizations from 'common/customizations';
import { CopySchemaParams, CopySchemaResponse, PreviewCopyParams, PreviewCopyResponse } from 'common/interfaces/copy';
import { ExplainParams } from 'common/interfaces/explain';
import { ExportConversion, ExportState, TableParams } from 'common/interfaces/exporter';
import { ImportOptions, ImportState } from 'common/interfaces/importer';
import { CheckRowsParams, CheckRowsResponse, CompareSchemasParams, CompareSchemasResponse, MigrationParams, MigrationResponse } from 'common/interfaces/schemaDiff';
import { NewTask, TaskError, TaskWarning } from 'common/interfaces/tasks';
import * as workers from 'common/interfaces/workers';
import { isConversion } from 'common/libs/conversion/convertSchema';
import { app, ipcMain, IpcMainInvokeEvent } from 'electron';
import * as fs from 'fs';
import { Worker } from 'worker_threads';

import { createTargetFile } from '../libs/copy/newDatabaseFile';
import { createTargetSchema, dropEmptySchema, prepareCopy } from '../libs/copy/prepareCopy';
import { prepareDataCopy, prepareFile, previewCopy, previewFile, PreviewOptions } from '../libs/dataCopy/prepareDataCopy';
import { DatabaseClient, hasCapability, requireCapability } from '../libs/db/core/contracts';
import { getSchemaDiagram } from '../libs/db/core/schemaDiagram';
import { scriptContextOf } from '../libs/db/core/scriptError';
import { getEngine } from '../libs/db/EngineRegistry';
import { readScriptSchemas } from '../libs/importers/readScriptSchemas';
import { ipcLogger } from '../libs/misc/ipcLogger';
import { validateSender } from '../libs/misc/validateSender';
import { checkRows } from '../libs/schemaDiff/checkRows';
import { readSchemas } from '../libs/schemaDiff/readSchemas';
import { writeMigration } from '../libs/schemaDiff/writeMigration';
import { assertNotBusy } from '../libs/tasks/busyGuard';
import { TaskRegistry, taskRegistry } from '../libs/tasks/TaskRegistry';
import { LocalTransfer, TransferWorker } from '../workers/LocalTransfer';
import { createCopyTask, createExportTask, createImportTask } from '../workers/transferTask';
import { createHandle, IpcEnvelope, IpcMainLike, UNAUTHORIZED } from './handle';

type StopPreview = () => void;

/** Workers can't load `electron`: what they need from it comes from here */
const getWorkerData = (): workers.WorkerData => ({ logsPath: app.getPath('logs') });

const round = (n: number) => Number(n.toFixed(1));

export default (connections: Record<string, DatabaseClient>, ipc: IpcMainLike = ipcMain, tasks: TaskRegistry = taskRegistry) => {
   const handle = createHandle(ipc);

   handle('create-schema', async (params) => {
      await requireCapability(connections[params.uid], 'schemas').createSchema(params);
   });

   handle('update-schema', async (params) => {
      assertNotBusy(tasks, 'update-schema', params);
      await requireCapability(connections[params.uid], 'schemas').alterSchema(params);
   });

   handle('delete-schema', async (params) => {
      assertNotBusy(tasks, 'delete-schema', params);
      await requireCapability(connections[params.uid], 'schemas').dropSchema(params);
   });

   handle('get-schema-diagram', async ({ uid, schema, tables }) => {
      return await getSchemaDiagram(connections[uid], schema, tables);
   });

   ipc.handle('get-schema-collation', async (event, params) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      try {
         const collation = await requireCapability(connections[params.uid], 'databaseCollation').getDatabaseCollation(
            params
         );

         return {
            status: 'success',
            response: collation
         };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   handle('get-structure', async (params) => {
      const structure: unknown = await connections[params.uid].getStructure(
         params.schemas
      );

      return structure;
   });

   handle('get-collations', async (uid) => {
      const result = await connections[uid].getCollations();

      return result;
   });

   handle('get-variables', async (uid) => {
      const result = await connections[uid].getVariables();

      return result;
   });

   handle('get-default-collation', async (uid) => {
      return await connections[uid].getDefaultCollation();
   });

   handle('get-engines', async (uid) => {
      const result: unknown = await connections[uid].getEngines();

      return result;
   });

   handle('get-version', async (uid) => {
      // Read on connect: queried again only if it failed then
      const result = connections[uid].serverVersion ?? await connections[uid].loadServerVersion();

      return result;
   });

   handle('get-processes', async (uid) => {
      const result = await connections[uid].getProcesses();

      return result;
   });

   handle('kill-process', async ({ uid, pid }) => {
      const result = await connections[uid].killProcess(pid);

      return result;
   });

   ipc.handle('use-schema', async (event, { uid, schema }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!schema) return;

      try {
         await connections[uid].use(schema);
         return { status: 'success' };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   /** Plan of a query on the connection of its tab (temporary tables, open transaction); not in the history */
   handle('explain-query', ({ uid, ...params }: ExplainParams & { uid: string }) =>
      requireCapability(connections[uid], 'explain').explainQuery(params));

   ipc.handle('raw-query', async (event, { uid, query, schema, tabUid, autocommit, maxRows }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!query) return;

      try {
         const result = await connections[uid].raw(query, {
            nest: true,
            details: true,
            comments: false,
            schema,
            tabUid,
            autocommit,
            maxRows
         });

         return { status: 'success', response: result, openTransaction: connections[uid].hasOpenTransaction(tabUid) };
      }
      catch (err) {
         // A failed statement of a script: where it stopped and the results before it
         return { status: 'error', response: err.toString(), script: scriptContextOf(err) ?? undefined, openTransaction: !!connections[uid]?.hasOpenTransaction(tabUid) };
      }
   });

   /**
    * Runs an export or an import on a worker thread (or in main for `transfersInMain` engines) as a task of the
    * registry: its progress, errors and end are there. The answer comes when it ends.
    */
   const runTransfer = (task: NewTask, worker: TransferWorker, init: unknown) => new Promise<IpcEnvelope>(resolve => {
      const { id } = tasks.start(task, { cancel: () => worker.postMessage({ type: 'cancel' }) });
      const end = (status: 'completed' | 'cancelled' | 'error', envelope: IpcEnvelope) => {
         tasks.finish(id, status, status === 'error' ? String(envelope.response) : undefined);
         resolve(envelope);
      };

      worker.postMessage(init);

      worker.on('message', (message: workers.WorkerIpcMessage) => {
         const { type, payload } = message;

         switch (type) {
            case 'export-progress': {
               const state = payload as ExportState;
               tasks.progress(id, {
                  percentage: state.totalItems ? round(state.currentItemIndex / state.totalItems * 100) : undefined,
                  op: state.op,
                  item: state.currentItem,
                  ...(state.rows === undefined ? {} : { rows: state.rows })
               });
               break;
            }
            case 'import-progress': {
               const state = payload as ImportState;
               tasks.progress(id, { percentage: round(Number(state.percentage)), queryCount: Number(state.queryCount) });
               break;
            }
            case 'query-error':
               tasks.addError(id, payload as TaskError);
               break;
            case 'warning':
               tasks.addWarning(id, payload as TaskWarning);
               break;
            case 'end':
               // The worker closes its connection and exits: terminate it only if it hangs
               setTimeout(() => worker.terminate(), 10000).unref();
               end('completed', { status: 'success', response: payload });
               break;
            case 'cancel': // aborted by the user (cancel-task)
               worker.terminate();
               end('cancelled', { status: 'success', response: { cancelled: true } });
               break;
            case 'error':
               worker.terminate();
               end('error', { status: 'error', response: payload });
               break;
         }
      });

      // An uncaught error or a crash (e.g. out of memory) of the thread: without these the UI waits forever
      worker.on('error', err => end('error', { status: 'error', response: err.toString() }));
      worker.on('exit', code => end('error', { status: 'error', response: `Operation ended with code: ${code}` }));
   });

   ipc.handle('export', async (event, { uid, type, tables: exported, overwrite, taskId, convertTo, ...rest }) => {
      if (!validateSender(event.senderFrame)) return UNAUTHORIZED;

      const preparing = tasks.prepare(taskId);

      try {
         // Read before the task exists: a failure here must not leave an export "running" forever
         const config = await requireCapability(connections[uid], 'dbConfig').getDbConfig();

         // The renderer asks the user (localized) before replacing a file: without that
         // confirmation an existing file is never overwritten, the export ends as cancelled
         if (overwrite !== true && fs.existsSync(rest.outputFile))
            return { status: 'success', response: { cancelled: true } };

         // For another engine: its tables are converted before the task, that only writes them
         const conversion = convertTo ? await prepareFile(connections[uid], { schema: rest.schema, tables: exported }, convertTo as ExportConversion) : undefined;
         if (preparing.isCancelled) return { status: 'success', response: { cancelled: true } };

         const worker: TransferWorker = getEngine(type).transfersInMain
            ? new LocalTransfer(createExportTask)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            : new Worker(new URL('../workers/exporter', import.meta.url), { workerData: getWorkerData() });

         const used = (exported as TableParams[] ?? []).filter(t => t.includeStructure || t.includeContent || t.includeDropStatement);
         return await runTransfer({
            id: taskId,
            kind: 'export',
            uid,
            schema: rest.schema,
            tables: used.map(t => t.table),
            file: rest.outputFile,
            busy: used.map(t => ({ uid, schema: rest.schema, table: t.table, use: 'export' as const }))
         }, worker, {
            type: 'init',
            client: { name: type, config },
            tables: exported,
            options: { ...rest, ...(conversion ? { conversion, tables: exported } : {}) }
         });
      }
      catch (err) {
         return { status: 'error', response: String(err) };
      }
      finally {
         tasks.prepared(taskId);
      }
   });

   /** Schemas an SQL file names, to choose where to import it */
   handle('read-script-schemas', ({ uid, type, file, entry }: Pick<ImportOptions, 'uid' | 'type' | 'file' | 'entry'>) => readScriptSchemas(connections[uid], type, file, entry));

   ipc.handle('import-sql', async (event, { taskId, ...options }: ImportOptions & { taskId: string }) => {
      if (!validateSender(event.senderFrame)) return UNAUTHORIZED;

      if (tasks.runningImport(options.uid))
         return { status: 'error', response: 'An import is already running on this connection' };

      // The worker opens connections of its own, that are not limited to reading
      if (connections[options.uid]?.isReadOnly)
         return { status: 'error', response: 'The connection is read-only' };

      try {
         const dbConfig = await requireCapability(connections[options.uid], 'dbConfig').getDbConfig();

         const worker: TransferWorker = getEngine(options.type).transfersInMain
            ? new LocalTransfer(createImportTask)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            : new Worker(new URL('../workers/importer', import.meta.url), { workerData: getWorkerData() });

         const used = new Set([...(options.destination === 'file' ? [] : [options.schema]), ...(options.writtenSchemas ?? [])]);
         return await runTransfer({
            id: taskId,
            kind: 'import-sql',
            uid: options.uid,
            schema: options.schema || options.writtenSchemas?.[0],
            file: options.file,
            busy: [...used].map(schema => ({ uid: options.uid, schema, use: 'import-schema' as const }))
         }, worker, { type: 'init', dbConfig, options });
      }
      catch (err) {
         return { status: 'error', response: String(err) };
      }
   });

   /** Previews in progress, to stop them: by their `taskId` */
   const previews = new Map<string, StopPreview>();

   /**
    * What a copy to another engine would do: tables, types and differences. Nothing is written, but the rows of a large
    * table can take long: its progress goes to the window, and `cancel-preview-copy` stops it.
    */
   ipc.handle('preview-copy', async (event, params: PreviewCopyParams): Promise<IpcEnvelope> => {
      if (!validateSender(event.senderFrame)) return UNAUTHORIZED;

      const { taskId, uid } = params;
      const source = connections[uid];
      const tabUid = `preview-${taskId}`;
      const controller = new AbortController();
      previews.set(taskId, () => {
         controller.abort();
         if (hasCapability(source, 'cancelQueries')) Promise.resolve(source.killTabQuery(tabUid)).catch((): null => null);
      });
      try {
         const options: PreviewOptions = {
            tabUid,
            signal: controller.signal,
            onProgress: progress => event.sender.send('preview-copy-progress', { taskId, ...progress })
         };
         const response: PreviewCopyResponse = params.targetClient
            ? await previewFile(source, params.targetClient, params, options)
            : await previewCopy(source, connections[params.targetUid], { ...params, targetSchema: params.targetSchema }, options);
         return { status: 'success', response };
      }
      catch (err) {
         return controller.signal.aborted
            ? { status: 'success', response: { cancelled: true } as PreviewCopyResponse }
            : { status: 'error', response: String(err) };
      }
      finally {
         previews.delete(taskId);
         await source?.destroyConnectionToCommit(tabUid);
      }
   });

   handle('cancel-preview-copy', (taskId: string) => {
      previews.get(taskId)?.();
   });

   /** Comparisons, counts of rows and migration scripts in progress, to stop them: by their `taskId` */
   const comparisons = new Map<string, AbortController>();

   /** A cancellation is an answer, not an error */
   const comparing = async (event: IpcMainInvokeEvent, taskId: string, run: (signal: AbortSignal) => Promise<unknown>): Promise<IpcEnvelope> => {
      if (!validateSender(event.senderFrame)) return UNAUTHORIZED;

      const controller = new AbortController();
      comparisons.set(taskId, controller);
      try {
         return { status: 'success', response: await run(controller.signal) };
      }
      catch (err) {
         return controller.signal.aborted ? { status: 'success', response: { cancelled: true } } : { status: 'error', response: String(err) };
      }
      finally {
         comparisons.delete(taskId);
      }
   };

   /** Differences between two schemas of the same type. It only reads the catalogs: nothing has to wait for it, so it's not a task */
   ipc.handle('compare-schemas', (event, params: CompareSchemasParams) => comparing(event, params.taskId, (signal): Promise<CompareSchemasResponse> =>
      readSchemas(connections[params.uid], connections[params.targetUid], params, {
         tabUids: [`compare-${params.taskId}-source`, `compare-${params.taskId}-target`],
         signal,
         onProgress: progress => event.sender.send('compare-schemas-progress', { taskId: params.taskId, ...progress })
      })));

   /** Script that makes the destination equal to the source, for the chosen differences. It only reads: the user runs it */
   ipc.handle('write-migration', (event, params: MigrationParams) => comparing(event, params.taskId, (signal): Promise<MigrationResponse> =>
      writeMigration(connections[params.targetUid], params, { tabUid: `migration-${params.taskId}`, signal })));

   /** Rows of the destination that would stop the script, or that would lose something. It only counts them */
   ipc.handle('check-rows', (event, params: CheckRowsParams) => comparing(event, params.taskId, async (signal): Promise<CheckRowsResponse> => ({
      checks: await checkRows(connections[params.targetUid], params, {
         tabUid: `rows-${params.taskId}`,
         signal,
         onProgress: (done, total) => event.sender.send('check-rows-progress', { taskId: params.taskId, done, total })
      })
   })));

   handle('cancel-compare-schemas', (taskId: string) => {
      comparisons.get(taskId)?.abort();
   });

   /**
    * Copy of a schema to another connection. With objects of the same name in the destination nothing is written: the
    * answer has them (`conflicts`), and the renderer asks again with the ones the user accepted to replace.
    */
   const copySchema = async (source: DatabaseClient, target: DatabaseClient, params: CopySchemaParams, preparing: { isCancelled: boolean }): Promise<IpcEnvelope> => {
      const { uid, schema, targetUid, targetSchema, isNewSchema, newFile } = params;
      const isTargetBusy = () => tasks.runningImport(targetUid);
      const busy: IpcEnvelope = { status: 'error', response: 'An import or a copy is already running on the connection of the destination' };
      if (isTargetBusy()) return busy;

      try {
         const isConverted = source && target && isConversion(customizations[source._client], target._client);
         const prepared = await (isConverted ? prepareDataCopy : prepareCopy)(source, target, params);
         if ('conflicts' in prepared) return { status: 'success', response: { conflicts: prepared.conflicts } as CopySchemaResponse };

         const { data, replaced } = prepared;
         for (const { name } of replaced.filter(({ type }) => type === 'table'))
            assertNotBusy(tasks, 'drop-table', { uid: targetUid, schema: targetSchema, table: name });
         if (isTargetBusy()) return busy; // Started in the meantime

         const tables = 'conversion' in data ? data.conversion.model.map(({ name }) => name) : data.tables.map(({ table }) => table);

         const cancelled: IpcEnvelope = { status: 'success', response: { cancelled: true } };
         if (preparing.isCancelled) return cancelled;
         if (isNewSchema) await createTargetSchema(source, target, schema, targetSchema);

         const createWorker = (): TransferWorker => [source, target].some(({ _client }) => getEngine(_client).transfersInMain)
            ? new LocalTransfer(createCopyTask)
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            : new Worker(new URL('../workers/copier', import.meta.url), { workerData: getWorkerData() });

         const result = preparing.isCancelled
            ? cancelled
            : await runTransfer({
               id: params.taskId,
               kind: 'copy',
               uid,
               schema,
               targetUid,
               targetFile: newFile?.databasePath,
               targetSchema,
               tables,
               busy: [
                  ...tables.map(table => ({ uid, schema, table, use: 'export' as const })),
                  { uid: targetUid, schema: targetSchema, use: 'import-schema' as const }
               ]
            }, createWorker(), { type: 'init', ...data });

         const isCompleted = result.status === 'success' && !(result.response as CopySchemaResponse)?.cancelled;
         if (isNewSchema && !isCompleted && !newFile) {
            await dropEmptySchema(target, targetSchema)
               .catch(err => ipcLogger({ content: `The schema of the stopped copy was not removed: ${err}`, cUid: targetUid, level: 'error' }));
         }
         return result;
      }
      catch (err) {
         return { status: 'error', response: String(err) };
      }
   };

   ipc.handle('copy-schema', async (event, params: CopySchemaParams): Promise<IpcEnvelope> => {
      if (!validateSender(event.senderFrame)) return UNAUTHORIZED;

      const { uid, schema, targetUid, newFile } = params;
      const source = connections[uid];
      const preparing = tasks.prepare(params.taskId);
      try {
         if (!newFile) return await copySchema(source, connections[targetUid], params, preparing);

         const file = await createTargetFile(source, targetUid, newFile, schema);
         const { schema: targetSchema, isNewSchema } = file;
         const result = await copySchema(source, file.client, { ...params, targetSchema, isNewSchema }, preparing);
         const { cancelled, conflicts } = (result.response ?? {}) as CopySchemaResponse;
         try {
            await file.close(result.status === 'success' && !cancelled && !conflicts);
         }
         catch (err) {
            const reason = result.status === 'error' ? `${result.response}\n` : '';
            return { status: 'error', response: `${reason}The incomplete database file could not be removed: ${err}` };
         }
         return result;
      }
      catch (err) {
         return { status: 'error', response: String(err) };
      }
      finally {
         tasks.prepared(params.taskId);
      }
   });

   ipc.handle('kill-tab-query', async (event, { uid, tabUid }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!tabUid) return;

      try {
         await requireCapability(connections[uid], 'cancelQueries').killTabQuery(tabUid);
         return { status: 'success' };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   ipc.handle('commit-tab', async (event, { uid, tabUid }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!tabUid) return;

      try {
         await connections[uid].commitTab(tabUid);
         return { status: 'success' };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   ipc.handle('rollback-tab', async (event, { uid, tabUid }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!tabUid) return;

      try {
         await connections[uid].rollbackTab(tabUid);
         return { status: 'success' };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   ipc.handle('is-tab-in-transaction', async (event, { uid, tabUid }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!tabUid) return;

      try {
         return { status: 'success', response: await connections[uid].isTabInTransaction(tabUid) };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });

   ipc.handle('destroy-connection-to-commit', async (event, { uid, tabUid }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (!tabUid) return;

      try {
         await connections[uid].destroyConnectionToCommit(tabUid);
         return { status: 'success' };
      }
      catch (err) {
         return { status: 'error', response: err.toString() };
      }
   });
};
