import * as importer from 'common/interfaces/importer';
import { EventEmitter } from 'events';
import * as fs from 'fs';

export class BaseImporter extends EventEmitter {
   protected _options: importer.ImportOptions;
   protected _isCancelled;
   /** The import stopped by itself with an error: the one of the interrupted reading would hide it */
   protected _isStopped = false;
   protected _fileHandler;
   protected _state;

   constructor (options: importer.ImportOptions) {
      super();
      this._options = options;
      this._isCancelled = false;
      this._fileHandler = fs.createReadStream(this._options.file, {
         flags: 'r',
         highWaterMark: 4 * 1024
      });
      this._state = {};

      this._fileHandler.once('error', err => {
         if (this._isStopped) return;
         this._isCancelled = true;
         this.emit('error', err);
      });
   }

   async run () {
      try {
         this.emit('start', this);
         await this.import();
      }
      catch (err) {
         this.emit('error', err);
         throw err;
      }
      finally {
         this._fileHandler.close();
         this.emit('end');
      }
   }

   /** On cancel the import stops by itself and ends (otherwise the worker thread is terminated) */
   get stopsOnCancel () {
      return false;
   }

   get isCancelled () {
      return this._isCancelled;
   }

   cancel () {
      this._isCancelled = true;
      this.emit('cancel');
      this.emitUpdate({ op: 'cancelling' });
   }

   emitUpdate (state: importer.ImportState) {
      this.emit('progress', { ...this._state, ...state });
   }

   import () {
      throw new Error('Exporter must implement the "import" method');
   }
}
