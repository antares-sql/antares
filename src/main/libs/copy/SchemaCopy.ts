import { CopyTaskData } from 'common/interfaces/copy';
import { ExportState } from 'common/interfaces/exporter';
import { TaskWarning } from 'common/interfaces/tasks';
import { maskErrorValues } from 'common/libs/maskErrorValues';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';

import { DatabaseClient } from '../db/core/contracts';
import { Engine } from '../db/EngineRegistry';
import { UndoError } from '../importers/sql/ScriptImporter';

export interface CopyClients {
   /** Connected */
   source: { client: DatabaseClient; engine: Engine };
   target: { client: DatabaseClient; engine: Engine };
}

/** One side stopped because the other one did: not the reason */
const CLOSED_PIPE = ['ERR_STREAM_DESTROYED', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_WRITE_AFTER_END', 'ABORT_ERR'];

const toError = (error: unknown) => error instanceof Error ? error : new Error(String(error));

/**
 * Copy of a schema to another connection: the script of an export goes directly into an import, that keeps the reading
 * at its pace. The first error stops both, and what was created is removed.
 *
 * Events: `progress` (ExportState), `warning` (TaskWarning).
 */
export class SchemaCopy extends EventEmitter {
   private readonly _pipe = new PassThrough();
   private _stop?: () => void;
   private _isCancelled = false;

   constructor (private readonly _clients: CopyClients, private readonly _data: CopyTaskData) {
      super();
   }

   /** Ends when nothing is running anymore: with the reason if it failed, or if something of a cancelled copy is left */
   async run (): Promise<{ cancelled: boolean }> {
      const { source, target } = this._clients;
      const { tables, exportOptions, importOptions, existingObjects, replacedObjects, excludedTables, missingTables, missingRoles } = this._data;
      this._pipe.on('error', (): null => null); // Both sides tell it

      const importer = await target.engine.createImporter(target.client, {
         ...importOptions,
         copy: { input: this._pipe, existingObjects }
      });
      if (this._isCancelled) return { cancelled: true };

      const exporter = source.engine.createExporter(source.client, tables, {
         ...exportOptions,
         copy: {
            output: this._pipe,
            excludedTables,
            missingTables,
            existingObjects,
            replacedObjects,
            missingRoles,
            onWarning: (warning: TaskWarning) => this.emit('warning', warning)
         }
      });

      let exportError: Error | undefined;
      let importError: Error | undefined;
      let state: ExportState = {};
      exporter.on('error', error => {
         exportError ??= toError(error);
      });
      importer.on('error', error => {
         importError ??= toError(error);
      });
      exporter.on('progress', progress => {
         state = progress;
         // The item in progress is not done yet
         this.emit('progress', { ...progress, currentItemIndex: Math.max(0, (progress.currentItemIndex ?? 0) - 1) });
      });

      this._stop = () => {
         importer.cancel();
         exporter.cancel();
         // The importer could be waiting for the next statement
         this._pipe.destroy(new Error('Copy cancelled'));
      };

      const ignore = (): null => null; // Errors come from the events
      const exporting = exporter.run().catch(ignore).then(() => {
         if (!exportError && !this._isCancelled && !this._pipe.destroyed)
            this.emit('progress', { ...state, currentItemIndex: state.totalItems, op: 'FINISHING' });
      });
      await Promise.all([exporting, importer.run().catch(ignore)]);

      const reason = importError instanceof UndoError ? importError.reason : importError;
      if (this._isCancelled) {
         if (importError instanceof UndoError) throw new UndoError(undefined, importError.left);
         return { cancelled: true };
      }

      const isConsequence = (error: Error) => CLOSED_PIPE.includes((error as NodeJS.ErrnoException).code);
      const failures = [reason, exportError].filter(Boolean);
      const failure = failures.find(error => !isConsequence(error)) ?? failures[0];
      if (!failure) return { cancelled: false };

      const error = new Error(maskErrorValues(failure.message));
      throw importError instanceof UndoError ? new UndoError(error, importError.left) : error;
   }

   cancel () {
      this._isCancelled = true;
      this._stop?.();
   }
}
