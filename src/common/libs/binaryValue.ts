/**
 * Bytes of a binary value sent back by the UI. Rows reach the renderer with Uint8Array values and
 * come back JSON-cloned ({ "0": 18, "1": 52, ... }) or as a serialized Buffer ({ type: 'Buffer', data }).
 */
export function binaryValue (value: unknown): Buffer | null {
   if (Buffer.isBuffer(value)) return value;
   if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);

   if (value && typeof value === 'object' && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      if (obj.type === 'Buffer' && Array.isArray(obj.data))
         return Buffer.from(obj.data as number[]);

      const keys = Object.keys(obj);
      const isByteArray = keys.length > 0 && keys.every((key, i) => {
         const byte = obj[key];
         return key === String(i) && Number.isInteger(byte) && (byte as number) >= 0 && (byte as number) <= 255;
      });
      if (isByteArray)
         return Buffer.from(keys.map(key => obj[key] as number));
   }

   return null;
}

/** Bytes in a file of rows (CSV, JSON, Markdown): in hexadecimal after 0x, that no import takes for another text */
export const bytesText = (bytes: Uint8Array): string => `0x${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex').toUpperCase()}`;

/** The bytes of a text of a file: written by `bytesText()`, or by the JSON of the old versions ({ type: 'Buffer', data }). Null for any other text */
export function textBytes (text: string): Buffer | null {
   if (/^0x(?:[\da-f]{2})*$/i.test(text)) return Buffer.from(text.slice(2), 'hex');
   if (!/^\{\s*"type"\s*:\s*"Buffer"/.test(text)) return null;
   try {
      return binaryValue(JSON.parse(text));
   }
   catch {
      return null;
   }
}

const UUID_TEXT = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * Bytes of a text typed or generated for a binary column: 0x00FF41, or the ones of the text itself.
 * A UUID is its 16 bytes in a column of that `size`, too short for its text
 */
export function typedBytes (text: string, size?: number): Buffer {
   if (UUID_TEXT.test(text) && size >= 16 && size < 36) return Buffer.from(text.replaceAll('-', ''), 'hex');
   return textBytes(text) ?? Buffer.from(text, 'utf8');
}
