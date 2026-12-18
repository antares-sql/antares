/** Extensions of DuckDB, downloaded in a folder of their own */
import { ServerExtension } from 'common/interfaces/extensions';
import { MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DuckDBClient } from '../../src/main/libs/clients/DuckDBClient';
import { createClient } from '../../src/main/libs/db/EngineRegistry';
import { getTestEngines } from './helpers/engines';

describe.runIf(getTestEngines().some(({ name }) => name === 'duckdb')).sequential('duckdb extensions', () => {
   let dir: string;
   const open: DuckDBClient[] = [];

   const connect = async () => {
      const client = createClient({ client: 'duckdb', uid: `C:ext-${open.length}`, params: { databasePath: MEMORY_DATABASE } as never, logger: ((): null => null) as never }) as unknown as DuckDBClient;
      await client.connect();
      open.push(client);
      await client.raw(`SET GLOBAL extension_directory = '${dir.replaceAll('\\', '/')}'`);
      return client;
   };
   const info = async (client: DuckDBClient, name: string): Promise<ServerExtension> => (await client.getExtensions()).find(extension => extension.name === name);

   beforeAll(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-ext-'));
   });

   afterAll(async () => {
      for (const client of open) await client.destroy();
      try {
         fs.rmSync(dir, { recursive: true, force: true });
      }
      catch { /* Windows keeps the loaded libraries locked until the process ends */ }
   });

   it('lists the ones of DuckDB, with what they are', async () => {
      const client = await connect();
      expect(await info(client, 'parquet')).toMatchObject({ isBuiltIn: true, isLoaded: true });
      expect(await info(client, 'inet')).toEqual({
         name: 'inet', description: expect.stringMatching(/IP/), aliases: [], isLoaded: false, isInstalled: false, isBuiltIn: false, isCommunity: false
      });
   });

   it('downloads one only when asked', async () => {
      const client = open[0];
      await expect(client.loadExtension({ name: 'inet', canDownload: false })).rejects.toThrow(/Download it/);
      expect(await client.loadExtension({ name: ' INET ', canDownload: true })).toEqual({ name: 'inet' });
      expect(await info(client, 'inet')).toMatchObject({ isLoaded: true, isInstalled: true });
      expect((await client.raw<{ rows: unknown[] }>('SELECT host(\'10.0.0.1/8\'::INET) AS h', { tabUid: 'T1' })).rows).toEqual([{ h: '10.0.0.1' }]);
   });

   it('loads a downloaded one again in another connection', async () => {
      const client = await connect();
      expect(await info(client, 'inet')).toMatchObject({ isLoaded: false, isInstalled: true });
      await client.loadExtension({ name: 'inet', canDownload: false });
      await client.loadExtension({ name: 'inet', canDownload: false });
      expect(await info(client, 'inet')).toMatchObject({ isLoaded: true });
   });

   it('knows the other names of an extension, also when asked as one of the community', async () => {
      const client = open[0];
      await expect(client.loadExtension({ name: 'postgres', isCommunity: true, canDownload: false })).rejects.toThrow(/Download it/);
      expect(await client.loadExtension({ name: 'json', isCommunity: true, canDownload: false })).toEqual({ name: 'json' });
   });

   it('loads one of the community', async () => {
      const client = open[0];
      expect(await client.loadExtension({ name: 'h3', isCommunity: true, canDownload: true })).toEqual({ name: 'h3', isCommunity: true });
      expect(await info(client, 'h3')).toMatchObject({ isLoaded: true, isCommunity: true });
   });

   it('refuses what is not a name, and tells when it does not exist', async () => {
      const client = open[0];
      for (const name of ['', 'C:/evil.duckdb_extension', 'inet FROM \'http://x\'', 'a;b'])
         await expect(client.loadExtension({ name, isCommunity: true, canDownload: true })).rejects.toThrow(/not the name/);
      await expect(client.loadExtension({ name: 'nope_nope', isCommunity: true, canDownload: true })).rejects.toThrow(/nope_nope/);
   });
});
