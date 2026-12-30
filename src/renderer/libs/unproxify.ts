/* eslint-disable @typescript-eslint/no-explicit-any */
import { toRaw } from 'vue';

/** Bytes as the JSON of a Buffer, that the main process reads back: as an object of numbers, no bytes would be just an empty object */
const bytesAsBuffer = (_key: string, value: unknown) => value instanceof Uint8Array ? { type: 'Buffer', data: [...value] } : value;

/**
 * @param {*} val
 * @param {Boolean} json converts the value in JSON object (default true)
 */
export function unproxify<T = any> (val: T, json = true): T {
   if (json)// JSON conversion
      return JSON.parse(JSON.stringify(val, bytesAsBuffer));
   else if (Array.isArray(val))// If array
      return toRaw(val);
   else if (typeof val === 'object') { // If object
      const result: any = {};
      for (const key in val)
         result[key] = toRaw(val[key]);

      return result;
   }
   else
      return toRaw(val);
}
