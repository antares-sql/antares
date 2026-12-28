const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUV'; // 32, a divisor of 256: every character is equally likely
const UID_LENGTH = 9;

// Read in blocks: an id is generated for every row of a result, and a call for each one is ten times slower
const randomBytes = new Uint8Array(UID_LENGTH * 256);
let position = randomBytes.length;

export function uidGen (prefix?: string) {
   if (position === randomBytes.length) {
      crypto.getRandomValues(randomBytes);
      position = 0;
   }

   let uid = '';
   for (const end = position + UID_LENGTH; position < end; position++)
      uid += CHARS[randomBytes[position] % CHARS.length];

   return prefix ? `${prefix}:${uid}` : uid;
}
