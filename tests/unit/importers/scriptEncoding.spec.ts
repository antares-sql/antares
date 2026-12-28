/** Encoding of the SQL files: UTF-16 with a BOM is what SQL Server Management Studio and Windows PowerShell write */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'zlib';

import application from '../../../src/main/ipc-handlers/application';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { readScriptSchemas } from '../../../src/main/libs/importers/readScriptSchemas';
import SQLServerImporter from '../../../src/main/libs/importers/sql/SQLServerImporter';
import { fakeIpc } from '../../helpers/fakeIpc';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));
vi.mock('electron-store', () => ({ default: class {} }));

/** SQL Server importer without a server: records the batches it would send */
class RecordingImporter extends SQLServerImporter {
   batches: string[] = [];

   protected open () {
      return Promise.resolve();
   }

   protected close () {
      return Promise.resolve();
   }

   protected async execute (batch: string) {
      this.batches.push(batch);
   }
}

const batches = [
   '/****** Object:  Table [vendite].[Città]    Script Date: 28/12/2026 ******/\r\nCREATE TABLE [vendite].[Città](\r\n\t[Nome] [nvarchar](50) NOT NULL\r\n)',
   'INSERT [vendite].[Città] ([Nome]) VALUES (N\'Čačak ✓ 東京 😀\')'
];
const script = batches.map(batch => `${batch}\r\nGO\r\n`).join('');

const utf16be = (text: string) => Buffer.from(text, 'utf16le').swap16();
const encodings: Record<string, Buffer> = {
   'UTF-8': Buffer.from(script),
   'UTF-8 with BOM': Buffer.from(`\uFEFF${script}`),
   'UTF-16 LE': Buffer.from(`\uFEFF${script}`, 'utf16le'),
   'UTF-16 BE': utf16be(`\uFEFF${script}`)
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-script-encoding-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const writeScript = (content: Buffer) => {
   const file = path.join(dir, 'script.sql');
   fs.writeFileSync(file, content);
   return file;
};

async function importScript (content: Buffer, chunkSize?: number) {
   const importer = new RecordingImporter(null, { uid: 'test', schema: '', destination: 'file', type: 'mssql', file: writeScript(content) });
   if (chunkSize) {
      const chunks: Buffer[] = [];
      for (let i = 0; i < content.length; i += chunkSize) chunks.push(content.subarray(i, i + chunkSize));
      Object.assign(importer, { openFile: async () => ({ stream: Readable.from(chunks), size: content.length }) });
   }
   let percentage: number;
   importer.on('progress', state => (percentage = state.percentage));
   await importer.run();
   expect(percentage).toBe(100);
   return importer.batches;
}

describe.each(Object.entries(encodings))('SQL file in %s', (_name, content) => {
   it('is imported', async () => {
      expect(await importScript(content)).toEqual(batches);
      expect(await importScript(gzipSync(content))).toEqual(batches);
   });

   it.each([2, 3, 7, 64])('is imported in chunks of %i bytes, also when they cut a character', async size => {
      expect(await importScript(content, size)).toEqual(batches);
   });

   it('tells its schemas before the import', async () => {
      const client = { raw: async () => ({ rows: [{ name: 'dbo' }] }) } as unknown as DatabaseClient;
      const { schemas } = await readScriptSchemas(client, 'mssql', writeScript(content));
      expect(schemas).toEqual(['vendite']);
   });

   it('is opened in a query tab', async () => {
      const { ipc, invoke } = fakeIpc();
      application(ipc);
      const text = await invoke('read-file', { filePath: writeScript(content), encoding: 'utf-8' }) as string;
      expect(text.replace(/^\uFEFF/, '')).toBe(script);
   });
});
