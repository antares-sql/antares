/** Rows per block of `streamRows()` */
export const STREAM_BATCH_SIZE = 1000;

/** Groups the rows of a source in blocks: the source is read only while the caller takes the blocks */
export async function * batchRows<T> (source: AsyncIterable<T> | Iterable<T>, size = STREAM_BATCH_SIZE): AsyncGenerator<T[]> {
   let batch: T[] = [];
   for await (const row of source) {
      batch.push(row);
      if (batch.length === size) {
         yield batch;
         batch = [];
      }
   }
   if (batch.length) yield batch;
}
