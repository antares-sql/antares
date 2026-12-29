/* eslint-disable @typescript-eslint/no-explicit-any */
import { toRaw } from 'vue';

/**
 * @param {*} val
 * @param {Boolean} json converts the value in JSON object (default true)
 */
export function unproxify<T = any> (val: T, json = true): T {
   if (json)// JSON conversion
      return JSON.parse(JSON.stringify(val));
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

/** Rows sent to find them in the database again. JSON has no NaN nor Infinity: as null they would find a row with NULL */
export const unproxifyRows = <T>(params: T): T => JSON.parse(
   JSON.stringify(params, (_key, value) => typeof value === 'number' && !Number.isFinite(value) ? String(value) : value)
);
