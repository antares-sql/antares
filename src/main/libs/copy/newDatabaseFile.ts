import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { NewDatabaseFile } from 'common/interfaces/copy';
import { isConversion } from 'common/libs/conversion/convertSchema';
import { fileName } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as path from 'path';

import { buildClientParams } from '../db/core/connectionParams';
import { DatabaseClient, hasCapability } from '../db/core/contracts';
import { createClient, loadEngine } from '../db/EngineRegistry';

/** Files the engines keep next to a database while it's open, or after a crash */
const SIDE_FILES = ['-journal', '-wal', '-shm', '.wal'];
/** The system can keep a file in use for a moment after it's closed */
const REMOVE_ATTEMPTS = 20;
const REMOVE_WAIT = 100;

async function removeFile (file: string) {
   for (let attempt = 1; ; attempt++) {
      try {
         await fs.promises.rm(file, { force: true });
         return;
      }
      catch (err) {
         if (attempt === REMOVE_ATTEMPTS) throw err;
         await new Promise(resolve => setTimeout(resolve, REMOVE_WAIT));
      }
   }
}

/** Destination of a copy that doesn't exist yet */
export interface TargetFile {
   client: DatabaseClient;
   /** Schema the copy writes, and if the empty database doesn't have it */
   schema: string;
   isNewSchema: boolean;
   /** Closes the database. `isKept` false: the copy didn't end, its file is removed */
   close: (isKept: boolean) => Promise<void>;
}

/** Types and functions of the source need its extensions: the ones already on this computer, nothing is downloaded */
async function loadSameExtensions (source: DatabaseClient, target: DatabaseClient) {
   if (source._client !== target._client || !hasCapability(source, 'extensions') || !hasCapability(target, 'extensions')) return;
   const loaded = (await target.getExtensions()).filter(({ isLoaded }) => isLoaded).map(({ name }) => name);
   for (const { name, isLoaded, isCommunity } of await source.getExtensions())
      if (isLoaded && !loaded.includes(name)) await target.loadExtension({ name, isCommunity, canDownload: false });
}

/** Creates the database file a copy goes to, and opens it. A file already there is never touched */
export async function createTargetFile (source: DatabaseClient, uid: string, { client, databasePath }: NewDatabaseFile, sourceSchema: string): Promise<TargetFile> {
   if (!source) throw new Error('Both connections must be open');
   const engine = await loadEngine(client);
   if (!customizations[client].newDatabaseFile || !engine.createDatabaseFile) throw new Error(`A copy can't create a database of ${client}`);
   if (fs.existsSync(databasePath)) throw new Error(`"${fileName(databasePath)}" already exists`);
   await engine.createDatabaseFile(databasePath);

   let target: DatabaseClient;
   const close = async (isKept: boolean) => {
      // Nothing to tell if it fails: a file still in use can't be removed, and that is told
      await Promise.resolve(target?.destroy()).catch((): null => null);
      if (isKept) return;
      for (const file of [databasePath, ...SIDE_FILES.map(suffix => `${databasePath}${suffix}`)]) await removeFile(file);
   };
   try {
      target = await createClient({ client, uid, params: buildClientParams({ client, databasePath, readonly: false } as ConnectionParams), poolSize: 1 });
      await target.connect();
      await loadSameExtensions(source, target);
      const [{ name: own }] = await target.getStructure(new Set()) as { name: string }[];
      // The code of the objects can have the name of their schema: from the same engine it stays the same
      const schema = isConversion(customizations[source._client], client) ? own : sourceSchema;
      // The database has the name of the file, and DuckDB refuses the names that can be both
      if (customizations[client].schemas && path.parse(databasePath).name.toLowerCase() === schema.toLowerCase())
         throw new Error(`"${fileName(databasePath)}" can't have the name of its schema`);
      return { client: target, schema, isNewSchema: schema !== own, close };
   }
   catch (err) {
      await close(false);
      throw err;
   }
}
