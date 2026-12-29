import * as exporter from 'common/interfaces/exporter';
import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';
import { ZipFile } from 'yazl';
import { createGzip } from 'zlib';

/** Output is collected in chunks of this size: one stream write per row would make gzip and fs much slower */
const WRITE_CHUNK_SIZE = 64 * 1024;

export class BaseExporter extends EventEmitter {
   protected _tables;
   protected _options;
   protected _isCancelled;
   /**
    * The file is written next to the chosen one, and takes its place only once it's complete: an export that stops
    * leaves neither a dump that looks whole nor the loss of the one that was there
    */
   private readonly _partialFile?: string;
   private readonly _targetFile?: string;
   private readonly _isReplacing: boolean = false;
   private _isOpened = false;
   protected _outputFileStream: fs.WriteStream;
   protected _processedStream: Writable;
   protected _state;
   private _lastAccessCheck = 0;
   private _buffer = '';

   constructor (tables: exporter.TableParams[], options: exporter.ExportOptions) {
      super();
      this._tables = tables;
      this._options = options;
      this._isCancelled = false;
      this._outputFileStream = null;
      if (!options.copy) {
         this._isReplacing = fs.existsSync(options.outputFile);
         if (this._isReplacing) fs.accessSync(options.outputFile, fs.constants.W_OK); // Told now, not after hours
         // The file, not the link to it
         this._targetFile = this._isReplacing ? fs.realpathSync(options.outputFile) : options.outputFile;
         const { dir, base } = path.parse(this._targetFile);
         this._partialFile = path.join(dir, `${base.slice(0, 100)}.${randomUUID().slice(0, 8)}.partial`);
         this._outputFileStream = fs.createWriteStream(this._partialFile, { flags: 'wx', flush: true });
      }
      this._outputFileStream?.once('open', () => {
         this._isOpened = true;
      });
      this._processedStream = null;
      this._state = {};

      this._processedStream = this._createOutput();

      let hasFailed = false;
      const onError = (err: Error) => {
         if (hasFailed) return;
         hasFailed = true;
         this._isCancelled = true;
         // Compressed: nothing reads its output anymore, who waits for it to drain must go on
         this._processedStream.destroy();
         this._outputFileStream?.destroy();
         this.emit('error', err);
      };
      this._processedStream.on('error', onError);
      this._outputFileStream?.on('error', onError);
      // Nobody reads the copy anymore: the importer stopped, and tells why
      options.copy?.output.on('close', () => {
         if (!this._processedStream.writableFinished) this._isCancelled = true;
      });
   }

   /** Stream the SQL is written to, that ends in the output file */
   private _createOutput (): Writable {
      if (this._options.copy) return this._options.copy.output;

      if (this._options.outputFormat === 'sql.gz') {
         const gzip = createGzip();
         gzip.pipe(this._outputFileStream);
         return gzip;
      }

      if (this._options.outputFormat === 'sql.zip') {
         const content = new PassThrough();
         const zip = new ZipFile();
         zip.on('error', (err: Error) => content.destroy(err));
         zip.addReadStream(content, path.basename(this._options.outputFile).replace(/\.zip$/i, ''));
         zip.end();
         zip.outputStream.pipe(this._outputFileStream);
         return content;
      }

      return this._outputFileStream;
   }

   async run () {
      let error: Error | undefined;
      try {
         this.emit('start', this);
         await this.dump();
         await this.flush();
      }
      catch (err) {
         error = err;
         this.emit('error', err);
         throw err;
      }
      finally {
         try {
            await this.cleanup();
         }
         catch (_) {} // Closing database resources must not hide the export result

         // Emit 'end' only once the output is fully written (otherwise it may be read truncated)
         if (this._outputFileStream) await this._closeFile(!!error);
         else await this._closeCopy(error);

         this.emit('end');
      }
   }

   private async _closeCopy (error?: Error) {
      const output = this._processedStream;
      // An incomplete copy must not look like a script that ended: its last statements would be run and committed
      if (error || this._isCancelled) output.destroy(error ?? new Error('Copy stopped'));

      await new Promise<void>(resolve => {
         if (output.destroyed) return resolve();
         output.once('finish', resolve);
         output.once('close', resolve);
         output.once('error', () => resolve());
         output.end();
      });
   }

   /** Puts the complete file in its place, removes an incomplete one */
   private async _closeFile (hasFailed: boolean) {
      const file = this._outputFileStream;
      await new Promise<void>(resolve => {
         if (file.closed) return resolve();
         file.once('close', resolve);
         if (hasFailed || this._isCancelled) {
            this._processedStream.destroy();
            file.destroy();
         }
         else this._processedStream.end();
      });

      try {
         // The last writes can fail too
         if (hasFailed || this._isCancelled) return;
         if (this._isReplacing) fs.chmodSync(this._partialFile, fs.statSync(this._targetFile).mode);
         else if (fs.existsSync(this._targetFile)) throw new Error(`The file ${path.basename(this._targetFile)} was created by something else during the export`);
         fs.renameSync(this._partialFile, this._targetFile);
      }
      catch (err) {
         this._isCancelled = true;
         this.emit('error', err);
      }
      finally {
         // Never one that could not be opened: it's not of this export
         if (this._isOpened) fs.rmSync(this._partialFile, { force: true });
      }
   }

   get isCancelled () {
      return this._isCancelled;
   }

   get outputFile () {
      return this._options.outputFile;
   }

   outputFileExists () {
      return fs.existsSync(this._options.outputFile);
   }

   cancel () {
      this._isCancelled = true;
      this.emit('cancel');
      this.emitUpdate({ op: 'cancelling' });
   }

   emitUpdate (state: exporter.ExportState) {
      this.emit('progress', { ...this._state, ...state });
   }

   /** Appends to the output: data is written in chunks (see flush) */
   async writeString (data: string) {
      if (this._isCancelled || !data) return;

      this._buffer += data;
      if (this._buffer.length >= WRITE_CHUNK_SIZE)
         await this.flush();
   }

   /**
    * Writes the collected output and waits when the stream buffer is full: rows are read from the
    * database faster than they are written (gzip, slow disks), and an unbounded buffer exhausts the
    * worker memory on big tables, freezing the export (#970).
    */
   async flush () {
      if (this._isCancelled || !this._buffer) return;

      const data = this._buffer;
      this._buffer = '';

      // The output file was deleted or moved: checked at most once per second (it is a syscall per write),
      // and only once the stream has created it (it is opened asynchronously)
      const now = Date.now();
      if (this._outputFileStream && !this._outputFileStream.pending && now - this._lastAccessCheck > 1000) {
         this._lastAccessCheck = now;
         try {
            fs.accessSync(this._partialFile);
         }
         catch (err) {
            this._isCancelled = true;

            const fileName = path.basename(this._options.outputFile);
            this.emit('error', `The file ${fileName} is not accessible`);
            return;
         }
      }

      // The importer of a copy stopped: nothing will ever be read, nor 'drain' emitted
      if (this._processedStream.destroyed) {
         this._isCancelled = true;
         return;
      }

      if (!this._processedStream.write(data)) {
         await new Promise<void>(resolve => {
            const done = () => {
               this._processedStream.off('drain', done);
               this._processedStream.off('error', done);
               this._processedStream.off('close', done);
               resolve();
            };
            this._processedStream.once('drain', done);
            this._processedStream.once('error', done);
            this._processedStream.once('close', done);
         });
      }
   }

   dump (): Promise<void> {
      throw new Error('Exporter must implement the "dump" method');
   }

   /** Releases the resources of the export (database connections): called once, also on errors and cancel */
   async cleanup (): Promise<void> {
      return undefined;
   }
}
