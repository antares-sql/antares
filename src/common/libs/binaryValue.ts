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
