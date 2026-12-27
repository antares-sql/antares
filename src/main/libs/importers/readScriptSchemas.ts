import { ClientCode } from 'common/interfaces/antares';
import { analyzeScriptSchemas } from 'common/libs/scriptSchemas';
import * as fs from 'fs';

import { DatabaseClient } from '../db/core/contracts';
import { loadEngine } from '../db/EngineRegistry';

/** Dumps name their schema at the start */
const READ_SIZE = 1024 * 1024;

/** Schemas named by the start of an SQL file */
export async function readScriptSchemas (client: DatabaseClient, type: ClientCode, file: string) {
   const defaultSchema = await (await loadEngine(type)).getScriptSchema?.(client);
   const handle = await fs.promises.open(file, 'r');
   try {
      const buffer = Buffer.alloc(READ_SIZE);
      const { bytesRead } = await handle.read(buffer, 0, READ_SIZE, 0);
      const { size } = await handle.stat();
      return analyzeScriptSchemas(buffer.toString('utf8', 0, bytesRead), type, { isWhole: bytesRead >= size, defaultSchema });
   }
   finally {
      await handle.close();
   }
}
