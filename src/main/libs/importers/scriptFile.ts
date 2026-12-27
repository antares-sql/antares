import * as fs from 'fs';
import { Readable } from 'stream';
import * as yauzl from 'yauzl';
import { createGunzip } from 'zlib';

/** An SQL script being read, also from a compressed file */
export interface ScriptFile {
   /** Text of the script */
   stream: Readable;
   size: number;
   /** How much of `size` was read, when it's not the length of the text: gzip files tell only their compressed size */
   position?: () => number;
}

type FileFormat = 'plain' | 'gzip' | 'zip';

/** From the first bytes, not the extension: the `.sql.zip` files of Antares up to 1.1.0-beta.1 are gzip */
async function readFormat (file: string): Promise<{ format: FileFormat; size: number }> {
   const handle = await fs.promises.open(file, 'r');
   try {
      const { buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0);
      const { size } = await handle.stat();
      const isGzip = buffer[0] === 0x1f && buffer[1] === 0x8b;
      const isZip = buffer.toString('latin1', 0, 2) === 'PK' && [0x0304, 0x0506].includes(buffer.readUInt16BE(2));
      return { format: isGzip ? 'gzip' : isZip ? 'zip' : 'plain', size };
   }
   finally {
      await handle.close();
   }
}

/** The scripts of an archive; the only file, whatever its name, when none is `.sql` */
async function readZipScripts (zip: yauzl.ZipFile) {
   const files: yauzl.Entry[] = [];
   for await (const entry of zip.eachEntry()) {
      // Folders, and the metadata macOS adds next to each file
      if (!entry.fileName.endsWith('/') && !/(^|\/)(__MACOSX\/|\._)/.test(entry.fileName)) files.push(entry);
   }
   const scripts = files.filter(({ fileName }) => /\.sql$/i.test(fileName));
   if (scripts.length) return scripts;
   if (files.length === 1) return files;
   throw new Error('The archive has no SQL file');
}

const openZip = (file: string) => yauzl.openPromise(file, { autoClose: false });

/** Names of the SQL files of a zip archive, empty for the other files */
export async function listScripts (file: string): Promise<string[]> {
   if ((await readFormat(file)).format !== 'zip') return [];

   const zip = await openZip(file);
   try {
      return (await readZipScripts(zip)).map(({ fileName }) => fileName);
   }
   finally {
      zip.close();
   }
}

/** Opens an SQL file: plain, gzip or zip (`entry`: the file to read, when the archive has more than one). Nothing is written to the disk */
export async function openScript (file: string, entry?: string): Promise<ScriptFile> {
   const { format, size } = await readFormat(file);

   if (format === 'zip') {
      const zip = await openZip(file);
      try {
         const scripts = await readZipScripts(zip);
         const script = entry ? scripts.find(({ fileName }) => fileName === entry) : scripts[0];
         if (!script) throw new Error(`"${entry}" is not in the archive`);
         if (!entry && scripts.length > 1) throw new Error('The archive has more than one SQL file: choose one');
         if (script.isEncrypted()) throw new Error('The archive is protected by a password: extract the SQL file and import that one');

         const stream = await zip.openReadStreamPromise(script);
         stream.once('close', () => zip.close());
         return { stream, size: script.uncompressedSize };
      }
      catch (err) {
         zip.close();
         throw err;
      }
   }

   const source = fs.createReadStream(file, { highWaterMark: 4 * 1024 });
   if (format === 'plain') return { stream: source, size };

   const stream = createGunzip();
   source.once('error', err => stream.destroy(err));
   stream.once('close', () => source.destroy());
   source.pipe(stream);
   return { stream, size, position: () => source.bytesRead };
}
