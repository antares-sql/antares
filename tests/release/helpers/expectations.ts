/**
 * Comparison of the upgraded profile with the snapshot taken from the previous release.
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * The part of `actual` shaped like `reference`: only the keys of `reference` are kept (newer versions may add
 * fields), recursively. Arrays of objects with a `uid` are matched by uid, other arrays by position.
 * `expect(pickKeys(actual, reference)).toEqual(reference)` then fails only for lost or changed data.
 */
export function pickKeys (actual: Json, reference: Json): Json {
   if (Array.isArray(reference)) {
      if (!Array.isArray(actual)) return actual;
      return reference.map((ref, i) => {
         const match = ref && typeof ref === 'object' && 'uid' in ref
            ? actual.find(item => item?.uid === ref.uid)
            : actual[i];
         return pickKeys(match, ref);
      });
   }
   if (reference && typeof reference === 'object') {
      if (!actual || typeof actual !== 'object') return actual;
      return Object.fromEntries(Object.keys(reference).map(key => [key, pickKeys(actual[key], reference[key])]));
   }
   return actual;
}

/** `obj` without `keys` (shallow copy) */
export function omit (obj: Json, keys: string[]): Json {
   return Object.fromEntries(Object.entries(obj ?? {}).filter(([key]) => !keys.includes(key)));
}
