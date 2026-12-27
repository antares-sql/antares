import { ClientCode } from 'common/interfaces/antares';
import { ScriptFileSchemas } from 'common/interfaces/importer';
import { analyzeScriptSchemas } from 'common/libs/scriptSchemas';

import { DatabaseClient } from '../db/core/contracts';
import { loadEngine } from '../db/EngineRegistry';
import { textEncoding } from '../misc/textEncoding';
import { listScripts, openScript } from './scriptFile';

/** Dumps name their schema at the start */
const READ_SIZE = 1024 * 1024;

/** Schemas named by the start of an SQL file. `entry`: the file of a zip archive with more than one */
export async function readScriptSchemas (client: DatabaseClient, type: ClientCode, file: string, entry?: string): Promise<ScriptFileSchemas> {
   const entries = await listScripts(file);
   if (entries.length > 1 && !entry) return { schemas: [], choice: 'any', databases: [], entries };

   const defaultSchema = await (await loadEngine(type)).getScriptSchema?.(client);
   const { stream } = await openScript(file, entry);
   const chunks: Buffer[] = [];
   let length = 0;
   let isWhole = true;
   for await (const chunk of stream as AsyncIterable<Buffer>) { // Leaving the loop closes the file
      chunks.push(chunk);
      length += chunk.length;
      if (length < READ_SIZE) continue;
      isWhole = false;
      break;
   }
   const start = Buffer.concat(chunks);
   const text = new TextDecoder(textEncoding(start)).decode(start);
   return { ...analyzeScriptSchemas(text, type, { isWhole, defaultSchema }), entries };
}
