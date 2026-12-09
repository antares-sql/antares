/**
 * Short, stable fingerprint of a text (FNV-1a 32 bit + length): the "version" of a query tab the AI agent read,
 * so a write based on an older read is refused instead of overwriting the user's changes.
 */
export function textVersion (text: string): string {
   let hash = 0x811c9dc5;
   for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
   }
   return `${(hash >>> 0).toString(16).padStart(8, '0')}-${text.length.toString(16)}`;
}
