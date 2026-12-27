import * as exporter from 'common/interfaces/exporter';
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
   /** Cancelled by the user (not by an error): the partial file is deleted */
   private _cancelRequested = false;
   /** An incomplete file is deleted after an error too */
   protected readonly _isWhole: boolean = false;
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
      this._outputFileStream = options.copy ? null : fs.createWriteStream(this._options.outputFile, { flags: 'w' });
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

         // Emit 'end' only once the file is fully written (otherwise it may be read truncated)
         const output = this._outputFileStream ?? this._processedStream;
         // An incomplete copy must not look like a script that ended: its last statements would be run and committed
         if (this._options.copy && (error || this._isCancelled))
            output.destroy(error ?? new Error('Copy stopped'));

         await new Promise<void>(resolve => {
            if (output.destroyed) return resolve();
            output.once('finish', resolve);
            output.once('close', resolve);
            output.once('error', () => resolve());
            this._processedStream.end();
         });

         // Never a file that could not be opened: it's not the one of this export
         if (this._outputFileStream && (this._cancelRequested || (error && this._isWhole && this._isOpened)))
            fs.rmSync(this._options.outputFile, { force: true });

         this.emit('end');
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
      this._cancelRequested = true;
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
            fs.accessSync(this._options.outputFile);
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
