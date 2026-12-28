import { randomBytes } from 'crypto';
import { once } from 'events';
import * as fs from 'fs';

import { RowsBatch } from '../db/core/contracts';
import { ExportCancelledError, ParquetWriteOptions } from './parquetWriter';
import { formatBatches, RowsFormatOptions } from './rowsFormat';

/** Counts the rows passing by, and stops between two blocks when the export is cancelled */
async function * counted (batches: AsyncIterable<RowsBatch>, options: ParquetWriteOptions, total: { rows: number }): AsyncGenerator<RowsBatch> {
   for await (const batch of batches) {
      yield batch;
      total.rows += batch.rows.length;
      options.onRows?.(total.rows);
      if (options.isCancelled?.()) throw new ExportCancelledError();
   }
}

/**
 * Writes all the rows of a query to a CSV, JSON, SQL, PHP or Markdown file, block by block, with the memory steady.
 * The file is written next to the target and renamed at the end: a failed or cancelled export leaves the target as it was.
 */
export async function writeRowsFile (batches: AsyncIterable<RowsBatch>, file: string, format: RowsFormatOptions, options: ParquetWriteOptions = {}): Promise<number> {
   const partial = `${file}.${randomBytes(4).toString('hex')}.tmp`;
   const out = fs.createWriteStream(partial, { encoding: 'utf8' });
   const total = { rows: 0 };
   let isWritten = false;
   // It can fail while no one waits for it (a folder that can't be written, a full disk): then it says nothing more
   let failure: Error | null = null;
   out.on('error', err => {
      failure ??= err;
   });
   const checkFile = () => {
      if (failure) throw failure;
   };

   try {
      for await (const chunk of formatBatches(counted(batches, options, total), format)) {
         checkFile();
         if (!out.write(chunk)) await once(out, 'drain');
      }

      checkFile();
      out.end();
      await once(out, 'finish');
      fs.renameSync(partial, file);
      isWritten = true;
      return total.rows;
   }
   finally {
      if (!isWritten) {
         out.destroy();
         if (!out.closed) await once(out, 'close').catch((): null => null);
         fs.rmSync(partial, { force: true });
      }
   }
}
