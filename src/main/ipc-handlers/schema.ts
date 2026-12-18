import * as workers from 'common/interfaces/workers';
import { app, dialog, ipcMain } from 'electron';
import * as fs from 'fs';
import { Worker } from 'worker_threads';

import { DatabaseClient, requireCapability } from '../libs/db/core/contracts';
import { getSchemaDiagram } from '../libs/db/core/schemaDiagram';
import { scriptContextOf } from '../libs/db/core/scriptError';
import { getEngine } from '../libs/db/EngineRegistry';
import { validateSender } from '../libs/misc/validateSender';
import { LocalTransfer, TransferWorker } from '../workers/LocalTransfer';
import { createExportTask, createImportTask } from '../workers/transferTask';
import { createHandle, IpcMainLike } from './handle';

/** Workers can't load `electron`: what they need from it comes from here */
const getWorkerData = (): workers.WorkerData => ({ logsPath: app.getPath('logs') });

export default (connections: Record<string, DatabaseClient>, ipc: IpcMainLike = ipcMain) => {
   const handle = createHandle(ipc);

   let exporter: TransferWorker = null;
   let importer: TransferWorker = null;

   handle('create-schema', async (params) => {
      await requireCapability(connections[params.uid], 'schemas').createSchema(params);
   });

   handle('update-schema', async (params) => {
      await requireCapability(connections[params.uid], 'schemas').alterSchema(params);
   });

   handle('delete-schema', async (params) => {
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

         return { status: 'success', response: result };
      }
      catch (err) {
         // A failed statement of a script: where it stopped and the results before it
         return { status: 'error', response: err.toString(), script: scriptContextOf(err) ?? undefined };
      }
   });

   ipc.handle('export', (event, { uid, type, tables, overwrite, ...rest }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (exporter !== null)
         return { status: 'error', response: 'An export is already running' };

      return new Promise((resolve/*, reject */) => {
         (async () => {
            // Read before the worker exists: a failure here must not leave an export "running" forever
            const config = await requireCapability(connections[uid], 'dbConfig').getDbConfig();

            // The renderer asks the user (localized) before replacing a file: without that
            // confirmation an existing file is never overwritten, the export ends as cancelled
            if (overwrite !== true && fs.existsSync(rest.outputFile)) {
               resolve({ status: 'success', response: { cancelled: true } });
               return;
            }

            // Init exporter thread
            const worker: TransferWorker = getEngine(type).transfersInMain
               ? new LocalTransfer(createExportTask)
               // eslint-disable-next-line @typescript-eslint/ban-ts-comment
               // @ts-ignore
               : new Worker(new URL('../workers/exporter', import.meta.url), { workerData: getWorkerData() });
            exporter = worker;
            // Events of this worker must not touch a newer one started in the meantime
            const release = () => {
               if (exporter === worker) exporter = null;
            };

            worker.postMessage({
               type: 'init',
               client: {
                  name: type,
                  config
               },
               tables,
               options: rest
            });

            // Exporter message listener
            worker.on('message', (message: workers.WorkerIpcMessage) => {
               const { type, payload } = message;

               switch (type) {
                  case 'export-progress':
                     event.sender.send('export-progress', payload);
                     break;
                  case 'end':
                     // The worker closes its connection and exits: terminate it only if it hangs
                     release();
                     setTimeout(() => worker.terminate(), 10000).unref();
                     resolve({ status: 'success', response: payload });
                     break;
                  case 'cancel': // aborted by the user (abort-export)
                     release();
                     worker.terminate();
                     resolve({ status: 'success', response: { cancelled: true } });
                     break;
                  case 'error':
                     release();
                     worker.terminate();
                     resolve({ status: 'error', response: payload });
                     break;
               }
            });

            // An uncaught error or a crash (e.g. out of memory) of the thread: without these the UI waits forever
            worker.on('error', err => {
               release();
               resolve({ status: 'error', response: err.toString() });
            });

            worker.on('exit', code => {
               release();
               resolve({ status: 'error', response: `Operation ended with code: ${code}` });
            });
         })().catch(err => resolve({ status: 'error', response: String(err) }));
      });
   });

   ipc.handle('abort-export', async (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      let willAbort = false;

      if (exporter) {
         const result = await dialog.showMessageBox({
            type: 'warning',
            message: 'Are you sure you want to abort the export',
            buttons: ['Cancel', 'Abort'],
            defaultId: 0,
            cancelId: 0
         });

         if (result.response === 1) {
            willAbort = true;
            exporter.postMessage({ type: 'cancel' });
         }
      }

      return { status: 'success', response: { willAbort } };
   });

   ipc.handle('import-sql', async (event, options) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      if (importer !== null)
         return { status: 'error', response: 'An import is already running' };

      return new Promise((resolve/*, reject */) => {
         (async () => {
            const dbConfig = await requireCapability(connections[options.uid], 'dbConfig').getDbConfig();

            // Init importer thread
            const worker: TransferWorker = getEngine(options.type).transfersInMain
               ? new LocalTransfer(createImportTask)
               // eslint-disable-next-line @typescript-eslint/ban-ts-comment
               // @ts-ignore
               : new Worker(new URL('../workers/importer', import.meta.url), { workerData: getWorkerData() });
            importer = worker;
            // Events of this worker must not touch a newer one started in the meantime
            const release = () => {
               if (importer === worker) importer = null;
            };

            worker.postMessage({
               type: 'init',
               dbConfig,
               options
            });

            // Importer message listener
            worker.on('message', (message: workers.WorkerIpcMessage) => {
               const { type, payload } = message;

               switch (type) {
                  case 'import-progress':
                     event.sender.send('import-progress', payload);
                     break;
                  case 'query-error':
                     event.sender.send('query-error', payload);
                     break;
                  case 'end':
                     // The worker closes its connection and exits: terminate it only if it hangs
                     release();
                     setTimeout(() => worker.terminate(), 10000).unref();
                     resolve({ status: 'success', response: payload });
                     break;
                  case 'cancel': // aborted by the user (abort-import-sql)
                     release();
                     worker.terminate();
                     resolve({ status: 'success', response: { cancelled: true } });
                     break;
                  case 'error':
                     release();
                     worker.terminate();
                     resolve({ status: 'error', response: payload });
                     break;
               }
            });

            // An uncaught error or a crash (e.g. out of memory) of the thread: without these the UI waits forever
            worker.on('error', err => {
               release();
               resolve({ status: 'error', response: err.toString() });
            });

            worker.on('exit', code => {
               release();
               resolve({ status: 'error', response: `Operation ended with code: ${code}` });
            });
         })().catch(err => resolve({ status: 'error', response: String(err) }));
      });
   });

   ipc.handle('abort-import-sql', async (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      let willAbort = false;

      if (importer) {
         const result = await dialog.showMessageBox({
            type: 'warning',
            message: 'Are you sure you want to abort the import',
            buttons: ['Cancel', 'Abort'],
            defaultId: 0,
            cancelId: 0
         });

         if (result.response === 1) {
            willAbort = true;
            importer.postMessage({ type: 'cancel' });
         }
      }

      return { status: 'success', response: { willAbort } };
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
