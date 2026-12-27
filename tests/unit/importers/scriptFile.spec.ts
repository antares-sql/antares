/** SQL files read by the import: plain, gzip and zip, recognized by their content */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZipFile } from 'yazl';
import { gzipSync } from 'zlib';

import { BaseExporter } from '../../../src/main/libs/exporters/BaseExporter';
import { listScripts, openScript } from '../../../src/main/libs/importers/scriptFile';

const SQL = `-- ünïcödé ✓\n${'INSERT INTO t VALUES (1);\n'.repeat(20000)}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-script-file-'));
const at = (name: string) => path.join(dir, name);

const writeZip = async (name: string, files: Record<string, string>, options = {}) => {
   const zip = new ZipFile();
   for (const [file, text] of Object.entries(files)) {
      if (file.endsWith('/')) zip.addEmptyDirectory(file);
      else zip.addBuffer(Buffer.from(text), file, options);
   }
   zip.end();
   const chunks: Buffer[] = [];
   for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
   fs.writeFileSync(at(name), Buffer.concat(chunks));
};

const read = async (name: string, entry?: string) => {
   const { stream, size, position } = await openScript(at(name), entry);
   const chunks: Buffer[] = [];
   for await (const chunk of stream) chunks.push(chunk as Buffer);
   const text = Buffer.concat(chunks);
   expect(position?.() ?? text.length).toBe(size); // The progress ends at 100%
   return text.toString();
};

class Dump extends BaseExporter {
   async dump () {
      await this.writeString(SQL);
   }
}

beforeAll(async () => {
   fs.writeFileSync(at('plain.sql'), SQL);
   fs.writeFileSync(at('empty.sql'), '');
   fs.writeFileSync(at('dump.sql.gz'), gzipSync(SQL));
   fs.writeFileSync(at('old.sql.zip'), gzipSync(SQL)); // Antares up to 1.1.0-beta.1
   fs.writeFileSync(at('truncated.sql.gz'), gzipSync(SQL).subarray(0, 300));
   await writeZip('one.zip', { 'folder/': '', '__MACOSX/._dump.sql': 'x', 'folder/dump.SQL': SQL, 'readme.txt': 'x' });
   await writeZip('stored.zip', { 'dump.sql': SQL }, { compress: false });
   await writeZip('zip64.zip', { 'dump.sql': SQL }, { forceZip64Format: true });
   await writeZip('other-name.zip', { dump: SQL });
   await writeZip('many.zip', { 'a.sql': 'SELECT 1;', 'b/b.sql': SQL });
   await writeZip('none.zip', { 'a.txt': 'x', 'b.txt': 'x' });

   // The flag of encrypted files, in both headers
   await writeZip('password.zip', { 'dump.sql': SQL });
   const locked = fs.readFileSync(at('password.zip'));
   locked[6] |= 1;
   locked[locked.indexOf('PK\x01\x02', 0, 'latin1') + 8] |= 1;
   fs.writeFileSync(at('password.zip'), locked);
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('script file', () => {
   it.each(['plain.sql', 'dump.sql.gz', 'old.sql.zip', 'one.zip', 'stored.zip', 'zip64.zip', 'other-name.zip'])('reads %s', async name => {
      expect(await read(name)).toBe(SQL);
   });

   it('reads an empty file', async () => {
      expect(await read('empty.sql')).toBe('');
   });

   it('asks which file of an archive with more than one', async () => {
      expect(await listScripts(at('many.zip'))).toEqual(['a.sql', 'b/b.sql']);
      expect(await read('many.zip', 'b/b.sql')).toBe(SQL);
      await expect(read('many.zip')).rejects.toThrow('more than one SQL file');
      await expect(read('many.zip', 'c.sql')).rejects.toThrow('not in the archive');
      expect(await listScripts(at('one.zip'))).toEqual(['folder/dump.SQL']);
      expect(await listScripts(at('old.sql.zip'))).toEqual([]);
   });

   it('tells why a file can\'t be read', async () => {
      await expect(read('password.zip')).rejects.toThrow('protected by a password');
      await expect(read('none.zip')).rejects.toThrow('no SQL file');
      await expect(read('truncated.sql.gz')).rejects.toThrow('unexpected end of file');
      await expect(read('missing.sql')).rejects.toThrow('ENOENT');
   });

   it.each(['sql', 'sql.gz', 'sql.zip'])('reads the %s written by the export', async outputFormat => {
      const outputFile = at(`export è.${outputFormat}`);
      await new Dump([], { outputFile, outputFormat } as never).run();
      const start = fs.readFileSync(outputFile).toString('latin1', 0, 2);
      expect(start).toBe({ sql: '--', 'sql.gz': '\x1f\x8b', 'sql.zip': 'PK' }[outputFormat]);
      expect(await read(path.basename(outputFile))).toBe(SQL);
      expect(await listScripts(outputFile)).toEqual(outputFormat === 'sql.zip' ? ['export è.sql'] : []);
   });

   it.each(['sql', 'sql.gz', 'sql.zip'])('ends when the %s file can\'t be written', async outputFormat => {
      const exporter = new Dump([], { outputFile: path.join(dir, 'missing', 'x'), outputFormat } as never);
      const errors: string[] = [];
      exporter.on('error', (err: Error) => errors.push(err.message));
      await exporter.run().catch((): null => null);
      expect(errors).toEqual([expect.stringContaining('ENOENT')]);
   });
});
