/**
 * Editing logic of masked inputs (dates and times) in overwrite mode: a typed character replaces the one
 * under the caret instead of pushing the following ones forward. DOM-free: the `v-mask` directive applies
 * the returned edits to the input.
 *
 * Mask syntax: `#` digit, `X` sign (`+` or `-`), any other character a literal separator,
 * e.g. `####-##-## ##:##:##.###X##`. The value is a prefix of the mask (it fills up while typing);
 * characters of a value longer than the mask are left as they are.
 */

/** Replace value.slice(start, end) with text, then put the caret at `caret` (index in the new value) */
export interface MaskEdit {
   start: number;
   end: number;
   text: string;
   caret: number;
}

const isSlot = (mask: string, i: number) => mask[i] === '#' || mask[i] === 'X';
// Characters past the end of the mask are treated as editable, so they can be deleted
const isEditable = (mask: string, i: number) => i >= mask.length || isSlot(mask, i);
const accepts = (slot: string, char: string) => slot === '#' ? /^\d$/.test(char) : /^[+-]$/.test(char);

/** Smallest edit that turns `before` into `after` */
const diff = (before: string, after: string, caret: number): MaskEdit => {
   let start = 0;
   while (start < before.length && start < after.length && before[start] === after[start]) start++;

   let suffix = 0;
   while (
      suffix < before.length - start &&
      suffix < after.length - start &&
      before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
   ) suffix++;

   return { start, end: before.length - suffix, text: after.slice(start, after.length - suffix), caret };
};

/** Typing or pasting `input` with the selection selStart-selEnd */
export const maskInsert = (mask: string, value: string, selStart: number, selEnd: number, input: string): MaskEdit | null => {
   // A selection reaching the end is replaced (select all + retype); inside the value, digits are overwritten
   let result = selEnd >= value.length ? value.slice(0, selStart) : value;
   let pos = selStart;

   for (const char of input) {
      if (pos >= mask.length) break;

      if (!isSlot(mask, pos)) {
         if (char === mask[pos]) { // The separator itself: step over it
            if (pos >= result.length) result += char;
            pos++;
            continue;
         }

         let slot = pos;
         while (slot < mask.length && !isSlot(mask, slot)) slot++;
         if (slot >= mask.length || !accepts(mask[slot], char)) continue;
         pos = slot;
      }
      else if (!accepts(mask[pos], char)) continue;

      if (pos < result.length)
         result = result.slice(0, pos) + char + result.slice(pos + 1);
      else
         result += mask.slice(result.length, pos) + char; // Separators before the slot, as v-mask did

      pos++;
   }

   if (result === value)
      return pos === selStart ? null : { start: selStart, end: selStart, text: '', caret: pos };

   return diff(value, result, pos);
};

/** Backspace (`backward`) or Delete (`forward`) with the selection selStart-selEnd */
export const maskDelete = (mask: string, value: string, selStart: number, selEnd: number, direction: 'backward' | 'forward'): MaskEdit | null => {
   let start = selStart;
   let end = selEnd;

   if (start === end) { // One editable character before or after the caret, skipping separators
      let i = direction === 'backward' ? start - 1 : start;
      while (i >= 0 && i < value.length && !isEditable(mask, i)) i += direction === 'backward' ? -1 : 1;
      if (i < 0 || i >= value.length) return null;
      start = i;
      end = i + 1;
   }

   if (end >= value.length) { // At the end: shorten, without leaving separators behind
      let result = value.slice(0, start);
      while (result.length && !isEditable(mask, result.length - 1)) result = result.slice(0, -1);
      return { start: result.length, end: value.length, text: '', caret: result.length };
   }

   // Inside the value: digits become 0, nothing shifts
   const text = [...value.slice(start, end)].map((char, i) => mask[start + i] === '#' ? '0' : char).join('');
   const caret = direction === 'backward' ? start : end;
   // Digits already 0: only the caret moves, without an empty step in the undo history
   if (text === value.slice(start, end)) return { start: caret, end: caret, text: '', caret };
   return { start, end, text, caret };
};

const partRange = (mask: string, start: number, digits: number): [number, number] => {
   const separator = start > 0 ? mask[start - 1] : '';

   if (separator === '' && digits === 4) return [0, 9999]; // Year
   if (separator === '-') return mask.slice(0, start).split('-').length === 2 ? [1, 12] : [1, 31]; // Month, day
   if ((separator === '' || separator === ' ') && digits === 2) return [0, 23]; // Hours
   if (separator === ':') return [0, 59];
   if (separator === 'X') return [0, 14]; // Hours of the UTC offset
   return [0, 10 ** digits - 1]; // Fraction of seconds and anything else
};

/** ↑ (`1`) or ↓ (`-1`) on the part under the caret, wrapping within its range */
export const maskStep = (mask: string, value: string, caret: number, delta: 1 | -1): MaskEdit | null => {
   const slot = isSlot(mask, caret) ? caret : isSlot(mask, caret - 1) ? caret - 1 : -1;
   if (slot < 0 || slot >= value.length) return null;

   if (mask[slot] === 'X')
      return { start: slot, end: slot + 1, text: value[slot] === '-' ? '+' : '-', caret };

   let start = slot;
   while (start > 0 && mask[start - 1] === '#') start--;
   let end = slot;
   while (end < mask.length && mask[end] === '#') end++;
   if (value.length < end) return null; // Part not typed yet

   const digits = end - start;
   const [min, max] = partRange(mask, start, digits);
   let next = Number(value.slice(start, end)) + delta;
   if (next > max) next = min;
   if (next < min) next = max;

   return { start, end, text: String(next).padStart(digits, '0'), caret };
};
