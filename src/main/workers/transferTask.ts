import * as antares from 'common/interfaces/antares';
import { CopyTaskData, DataCopyTaskData } from 'common/interfaces/copy';
import { ImportOptions } from 'common/interfaces/importer';
import { WorkerIpcMessage } from 'common/interfaces/workers';

import { SchemaCopy } from '../libs/copy/SchemaCopy';
import { DataCopy } from '../libs/dataCopy/DataCopy';
import { DatabaseClient } from '../libs/db/core/contracts';
import { loadEngine, loadScriptEngine } from '../libs/db/EngineRegistry';
import { ConvertedExporter } from '../libs/exporters/sql/ConvertedExporter';

/** What a task needs from where it runs: a worker thread, or the main process (LocalTransfer) */
export interface TransferHost {
   send: (message: WorkerIpcMessage) => void;
   logError: (message: string) => void;
   /** The connection is closed: nothing else will be sent */
   onClosed: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TransferHandler = (data: any) => Promise<void>;

/**
 * Closes the database connection and lets the thread exit by itself: terminating a thread with open
 * sockets and native modules can crash the app (#841)
 */
const close = async (connection: { destroy: () => unknown }, host: TransferHost) => {
   try {
      await connection.destroy();
   }
   catch (err) {
      host.logError(err.toString());
   }
   host.onClosed();
};

/** Handles the messages of an SQL export: `init`, then `cancel` */
export const createExportTask = (host: TransferHost): TransferHandler => {
   let exporter: antares.Exporter;
   let cancelledEarly = false;

   return async data => {
      const { type, client, tables, options } = data;

      if (type === 'init') {
         try {
            const engine = await loadEngine(client.name);
            if (cancelledEarly) return;
            if (!engine.createExporter) {
               host.send({
                  type: 'error',
                  payload: `"${client.name}" exporter not aviable`
               });
               return;
            }

            const connection = engine.createClient({
               client: client.name,
               params: client.config,
               poolSize: 5
            });
            await connection.connect();
            if (cancelledEarly) return await close(connection, host);

            exporter = options.conversion
               ? new ConvertedExporter({ client: connection, engine }, await loadScriptEngine(options.conversion.client), options)
               : engine.createExporter(connection, tables, options);
            if (cancelledEarly) exporter.cancel();

            // An error ends the thread: the one of a file for another engine is told once its incomplete file is deleted
            let failure: string | undefined;
            exporter.once('error', err => {
               host.logError(err.toString());
               failure = err.toString();
               if (!options.conversion) host.send({ type: 'error', payload: failure });
            });

            let cancelRequested = false;
            exporter.once('cancel', () => {
               cancelRequested = true;
            });

            // 'end' comes once the exporter has released its connections and closed (or deleted, if cancelled) the file
            exporter.once('end', async () => {
               if (cancelRequested) {
                  // The main process terminates the thread on 'cancel': close the connection first
                  await close(connection, host);
                  host.send({ type: 'cancel', payload: undefined });
                  return;
               }
               if (failure !== undefined && options.conversion) {
                  await close(connection, host);
                  host.send({ type: 'error', payload: failure });
                  return;
               }

               host.send({
                  type: 'end',
                  payload: { cancelled: exporter.isCancelled }
               });
               close(connection, host);
            });

            exporter.on('progress', state => {
               host.send({
                  type: 'export-progress',
                  payload: state
               });
            });

            exporter.run().catch((): null => null); // Errors are already reported by the 'error' event
         }
         catch (err) {
            host.logError(err.toString());
            host.send({
               type: 'error',
               payload: err.toString()
            });
         }
      }
      else if (type === 'cancel') {
         if (exporter) exporter.cancel();
         else { // Driver still loading or connecting: nothing written yet
            cancelledEarly = true;
            host.send({ type: 'cancel', payload: undefined });
         }
      }
   };
};

/** Handles the messages of an SQL import: `init`, then `cancel` */
export const createImportTask = (host: TransferHost): TransferHandler => {
   let importer: antares.Importer;
   let cancelledEarly = false;

   return async (data: { type: string; dbConfig: antares.ClientParams['params']; options: ImportOptions }) => {
      const { type, dbConfig, options } = data;

      if (type === 'init') {
         try {
            const engine = await loadEngine(options.type);
            if (cancelledEarly) return;
            if (!engine.createImporter) {
               host.send({
                  type: 'error',
                  payload: `"${options.type}" importer not aviable`
               });
               return;
            }

            const connection = engine.createClient({
               client: options.type,
               params: {
                  ...dbConfig,
                  schema: options.schema
               } as antares.ClientParams['params'],
               poolSize: 1
            });

            importer = await engine.createImporter(connection, options);

            importer.once('error', err => {
               // Aborting the reading of the file fails it: not an error once the user cancelled (in main, where
               // no thread is terminated, it would reach the user as a notification)
               if (importer.isCancelled) {
                  host.send({ type: 'cancel', payload: undefined });
                  return;
               }
               host.logError(err.toString());
               host.send({
                  type: 'error',
                  payload: err.toString()
               });
            });

            // Importers that stop by themselves end before the thread is terminated (connections closed)
            let cancelRequested = false;
            importer.once('cancel', () => {
               if (importer.stopsOnCancel)
                  cancelRequested = true;
               else
                  host.send({ type: 'cancel', payload: undefined });
            });

            importer.once('end', async () => {
               if (cancelRequested) {
                  await close(connection, host);
                  host.send({ type: 'cancel', payload: undefined });
                  return;
               }

               host.send({
                  type: 'end',
                  payload: { cancelled: importer.isCancelled }
               });
               close(connection, host);
            });

            importer.on('progress', state => {
               host.send({
                  type: 'import-progress',
                  payload: state
               });
            });

            importer.on('query-error', state => {
               host.send({
                  type: 'query-error',
                  payload: state
               });
            });

            importer.run().catch((): null => null); // Errors are already reported by the 'error' event
         }
         catch (err) {
            host.logError(err.toString());
            host.send({
               type: 'error',
               payload: err.toString()
            });
         }
      }
      else if (type === 'cancel') {
         if (importer) importer.cancel();
         else { // Driver still loading: nothing run yet
            cancelledEarly = true;
            host.send({ type: 'cancel', payload: undefined });
         }
      }
   };
};

/** Handles the messages of a copy between two connections: `init`, then `cancel` */
export const createCopyTask = (host: TransferHost): TransferHandler => {
   let copy: SchemaCopy | DataCopy | undefined;
   let isCancelled = false;

   const run = async ({ source, target, ...data }: CopyTaskData | DataCopyTaskData) => {
      const [sourceEngine, targetEngine] = await Promise.all([loadEngine(source.client), loadEngine(target.client)]);
      const clients: DatabaseClient[] = [];
      try {
         // The rows are in the statements of a copy to another engine: they are not logged
         const isConverted = 'conversion' in data;
         const silent = isConverted ? { logger: (): null => null } : {};
         const sourceClient = sourceEngine.createClient({ client: source.client, params: source.config, poolSize: 5, ...silent });
         const targetClient = targetEngine.createClient({ client: target.client, params: target.config, poolSize: 1, ...silent });
         clients.push(sourceClient, targetClient);
         await sourceClient.connect();
         if (isCancelled) return { cancelled: true };

         const copyClients = {
            source: { client: sourceClient, engine: sourceEngine },
            target: { client: targetClient, engine: targetEngine }
         };
         if ('conversion' in data) {
            await targetClient.connect();
            await targetClient.loadServerVersion();
            if (isCancelled) return { cancelled: true };
            copy = new DataCopy(copyClients, data.conversion);
         }
         else copy = new SchemaCopy(copyClients, { source, target, ...data });
         copy.on('progress', payload => host.send({ type: 'export-progress', payload }));
         copy.on('warning', payload => host.send({ type: 'warning', payload }));
         return await copy.run();
      }
      finally {
         // Before telling the end: main can then remove the schema it created
         for (const client of clients) {
            try {
               await client.destroy();
            }
            catch (err) {
               host.logError(String(err));
            }
         }
      }
   };

   return async ({ type, ...data }) => {
      if (type === 'cancel') {
         isCancelled = true;
         copy?.cancel();
         return;
      }
      if (type !== 'init') return;

      try {
         const { cancelled } = await run(data);
         host.send(cancelled ? { type: 'cancel', payload: undefined } : { type: 'end', payload: { cancelled: false } });
      }
      catch (err) {
         host.logError(String(err));
         host.send({ type: 'error', payload: String(err) });
      }
      host.onClosed();
   };
};
