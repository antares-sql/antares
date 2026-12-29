import { EventEmitter } from 'events';

/**
 * The rows of a stream, until its connection is lost. The drivers tell it with an event of the connection, not of the
 * stream: who waits for the next row would wait forever.
 * `open` is called with the listeners already there, as a connection that is already closed tells it at once.
 */
export async function * whileConnected<T> (connection: EventEmitter, open: () => AsyncIterable<T>): AsyncGenerator<T> {
   let error: Error | undefined;
   let fail: ((error: Error) => void) | undefined;
   const onLost = (reason?: Error) => {
      error ??= reason instanceof Error ? reason : new Error('The connection was closed while reading the rows');
      fail?.(error);
   };
   connection.on('error', onLost);
   connection.on('end', onLost);

   let iterator: AsyncIterator<T> | undefined;
   let isRead = false;
   try {
      iterator = open()[Symbol.asyncIterator]();
      while (true) {
         // Not a race with one promise for all the rows: it would hold a reaction for each of them
         const { value, done } = await new Promise<IteratorResult<T>>((resolve, reject) => {
            if (error) return reject(error);
            fail = reject;
            iterator.next().then(resolve, reject);
         });
         if (done) {
            isRead = true;
            return;
         }
         yield value;
      }
   }
   finally {
      connection.off('error', onLost);
      connection.off('end', onLost);
      // Without a connection it would never answer
      if (iterator && !isRead && !error) await iterator.return?.();
   }
}
