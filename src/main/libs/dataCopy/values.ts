import { ColumnKind } from 'common/interfaces/conversion';

/** A value on its way between two engines: numbers, dates and JSON as text, to lose nothing */
export type CopyValue = string | boolean | Buffer | null;

const NOT_FINITE: Record<string, string> = {
   nan: 'NaN', inf: 'Infinity', infinity: 'Infinity', '+infinity': 'Infinity', '-inf': '-Infinity', '-infinity': '-Infinity'
};
const DATE = /^(?!0000)\d{4}-(?!00)\d{2}-(?!00)\d{2}$/;
const TIMESTAMP = /^(?!0000)\d{4}-(?!00)\d{2}-(?!00)\d{2}(?: ([01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;
const TIME = /^(?:[01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d+)?)?$/;
/** UTC, as the engines write it: the instants are always read in it */
const UTC = /\s*(?:UTC|GMT|Z|[+-]00(?::?00)?)$/i;

const bytesOf = (raw: unknown): Buffer | null => {
   // DuckDB has an object of its own for them
   const data = raw instanceof Uint8Array ? raw : (raw as { bytes?: Uint8Array })?.bytes;
   if (!(data instanceof Uint8Array)) return null;
   return Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
};

/** With the hours and the seconds a source without types can leave out */
const complete = (text: string) => text.replace(/^(\d{4}-\d{2}-\d{2})T/, '$1 ').replace(/^\d{4}-\d{2}-\d{2}$/, '$& 00:00:00').replace(/ \d{2}:\d{2}$/, '$&:00');

/** A value as a driver gives it, in the form of its kind */
export function readValue (kind: ColumnKind, raw: unknown, isFixed = false): CopyValue {
   if (raw === null || raw === undefined) return null;
   const bytes = bytesOf(raw);
   if (bytes) {
      if (kind === 'boolean') return bytes.some(Boolean); // BIT(1)
      return bytes; // Also in a column for other values, in SQLite
   }
   if (kind === 'boolean') return typeof raw === 'boolean' ? raw : /^(?:1|t|true)$/i.test(String(raw)) ? true : /^(?:0|f|false)$/i.test(String(raw)) ? false : String(raw);

   const text = String(raw);
   switch (kind) {
      case 'decimal':
      case 'float':
         return NOT_FINITE[text.toLowerCase()] ?? text;
      case 'date':
         return /^\d{4}-\d{2}-\d{2}[ T]/.test(text) ? text.slice(0, 10) : text;
      case 'timestamp':
         return complete(text);
      case 'timestamptz':
         return complete(text.replace(UTC, ''));
      case 'time':
         return text.replace(/^\d{2}:\d{2}$/, '$&:00');
      case 'text':
         return isFixed ? text.replace(/ +$/, '') : text;
      default:
         return text;
   }
}

/** A date or a number not every engine can have */
export function isInvalid (kind: ColumnKind, value: CopyValue): boolean {
   if (typeof value !== 'string') return false;
   switch (kind) {
      case 'decimal':
      case 'float': return /^(?:NaN|-?Infinity)$/.test(value);
      case 'date': return !DATE.test(value);
      case 'timestamp':
      case 'timestamptz': return !TIMESTAMP.test(value);
      case 'time': return !TIME.test(value);
      default: return false;
   }
}
