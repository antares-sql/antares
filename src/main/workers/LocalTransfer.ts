import { EventEmitter } from 'events';

import { TransferHandler, TransferHost } from './transferTask';

/** The part of a worker thread used to run an export or an import */
export interface TransferWorker {
   postMessage (message: unknown): void;
   terminate (): unknown;
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   on (event: string, listener: (...args: any[]) => void): unknown;
}

/**
 * Runs an export or an import in the main process, with the messages of the worker threads. For the engines whose
 * database can't be opened again by a thread (`transfersInMain`): their queries run on threads of the driver, so the
 * main process only formats the rows, a chunk at a time.
 */
export class LocalTransfer extends EventEmitter implements TransferWorker {
   private readonly _handler: TransferHandler;

   constructor (createTask: (host: TransferHost) => TransferHandler) {
      super();
      this._handler = createTask({
         send: message => this.emit('message', message),
         // In the log file, as the threads do: who started the task shows its error
         logError: content => {
            import('electron-log/main').then(({ default: log }) => log.error(content)).catch((): null => null);
         },
         onClosed: () => null
      });
   }

   /** Delivered later, like between threads: the sender may still have to add its listeners */
   postMessage (message: unknown) {
      setImmediate(() => {
         this._handler(message).catch(err => this.emit('error', err));
      });
   }

   /** Tasks end by themselves: there is no thread to stop */
   terminate (): void {
      return undefined;
   }
}
