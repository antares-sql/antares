/** The values of a JSON file as they are written: read as numbers of JavaScript or of DuckDB, they would lose digits */
import * as fs from 'fs';
import { pipeline, Readable } from 'stream';
import { TextDecoder } from 'util';
import * as zlib from 'zlib';

const CHUNK_SIZE = 1024 * 1024;

/** Position after the string that starts at `start`, -1 if it isn't complete */
const stringEnd = (text: string, start: number) => {
   const marks = /["\\]/g;
   marks.lastIndex = start + 1;
   for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
      if (mark[0] === '"') return mark.index + 1;
      marks.lastIndex = mark.index + 2; // The escaped character
   }
   return -1;
};

/** Position after the value that starts at `start`, -1 if it isn't complete */
const valueEnd = (text: string, start: number) => {
   if (text[start] === '"') return stringEnd(text, start);

   if (text[start] !== '{' && text[start] !== '[') {
      const end = /[\s,\]}]/g;
      end.lastIndex = start;
      return end.exec(text)?.index ?? -1;
   }

   const marks = /["[\]{}]/g;
   marks.lastIndex = start;
   let depth = 0;
   for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
      if (mark[0] === '"') {
         const end = stringEnd(text, mark.index);
         if (end < 0) return -1;
         marks.lastIndex = end;
      }
      else if (mark[0] === '{' || mark[0] === '[') depth++;
      else if (--depth === 0) return mark.index + 1;
   }
   return -1;
};

/** Position of the first character from `start` that is not a space nor one of `others` */
const skip = (text: string, start: number, others = '') => {
   while (start < text.length && (/\s/.test(text[start]) || others.includes(text[start]))) start++;
   return start;
};

const malformed = () => new Error('The JSON of the file is malformed');

/** The members of an object, their values as written */
export const jsonMembers = (object: string): Map<string, string> => {
   const members = new Map<string, string>();
   let position = skip(object, 1, ',');
   while (object[position] !== '}') {
      const keyEnd = object[position] === '"' ? stringEnd(object, position) : -1;
      if (keyEnd < 0) throw malformed();
      const key = JSON.parse(object.slice(position, keyEnd)) as string;
      const colon = skip(object, keyEnd);
      const start = skip(object, colon + 1);
      const end = valueEnd(object, start);
      if (object[colon] !== ':' || end <= start) throw malformed();
      if (members.has(key)) throw new Error(`An object of the file has the key "${key}" twice`);
      members.set(key, object.slice(start, end));
      position = skip(object, end, ',');
   }
   return members;
};

/** The values of a text that comes in pieces: the elements of its array, or one after the other */
export async function * jsonValues (chunks: AsyncIterable<string>, isArray: boolean): AsyncGenerator<string[]> {
   let text = '';
   let isOpen = !isArray;
   let isClosed = false;

   /** The complete values of the text, that keeps the rest */
   const take = () => {
      const values: string[] = [];
      let position = 0;
      for (;;) {
         position = skip(text, position, isOpen && !isClosed ? ',' : '');
         if (position === text.length) break;
         if (!isOpen) {
            if (text[position++] !== '[') throw malformed();
            isOpen = true;
            continue;
         }
         if (isClosed) throw malformed();
         if (isArray && text[position] === ']') {
            isClosed = true;
            position++;
            continue;
         }
         const end = valueEnd(text, position);
         if (end < 0) break;
         if (end === position) throw malformed();
         values.push(text.slice(position, end));
         position = end;
      }
      text = text.slice(position);
      return values;
   };

   for await (const chunk of chunks) {
      text += chunk;
      yield take();
   }
   text += '\n'; // The end of a number
   yield take();
   if (text || isArray !== isClosed) throw malformed();
}

/** The text of a file, also compressed, in pieces */
export async function * fileText (file: string): AsyncGenerator<string> {
   const source = fs.createReadStream(file, { highWaterMark: CHUNK_SIZE });
   const unzip = /\.gz$/i.test(file) ? zlib.createGunzip({ chunkSize: CHUNK_SIZE }) : /\.zst$/i.test(file) ? zlib.createZstdDecompress({ chunkSize: CHUNK_SIZE }) : null;
   // An error of the file is one of the stream read here
   const stream: Readable = unzip ? pipeline(source, unzip, () => undefined) : source;
   const decoder = new TextDecoder('utf-8', { fatal: true });
   try {
      for await (const chunk of stream) yield decoder.decode(chunk as Buffer, { stream: true });
      yield decoder.decode();
   }
   finally {
      source.destroy();
      stream.destroy();
   }
}

/** First character of the file that is not a space; a byte order mark counts */
export const firstCharacter = async (file: string): Promise<string> => {
   for await (const text of fileText(file)) {
      const character = text.trimStart()[0];
      if (character) return character;
   }
   return '';
};
