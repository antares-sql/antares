/**
 * tedious reads the DECIMAL and the MONEY as JavaScript numbers, that don't have all their digits, and has no option for
 * it: here its reader gives them as text. After its update valueIntegrity.spec.ts tells if this still works.
 */
import valueParser = require('tedious/lib/value-parser');

type ReadValue = typeof valueParser.readValue;

/** `unscaled` with the point before its last `scale` digits, as SQL Server shows it */
const decimalText = (unscaled: bigint, scale: number) => {
   const digits = String(unscaled < 0n ? -unscaled : unscaled).padStart(scale + 1, '0');
   const integer = digits.slice(0, digits.length - scale);
   return `${unscaled < 0n ? '-' : ''}${integer}${scale ? `.${digits.slice(-scale)}` : ''}`;
};

/** A sign (1: positive), then an integer of 4 to 16 bytes, the lowest first */
const readDecimal = (bytes: Buffer, scale: number) => {
   const digits = BigInt(`0x${Buffer.from(bytes.subarray(1)).reverse().toString('hex')}`);
   return decimalText(bytes[0] === 1 ? digits : -digits, scale);
};

/** Ten-thousandths: 4 bytes, or 8 with the highest 4 first */
const readMoney = (bytes: Buffer) => decimalText(bytes.length === 4
   ? BigInt(bytes.readInt32LE(0))
   : (BigInt(bytes.readInt32LE(0)) << 32n) + BigInt(bytes.readUInt32LE(4)), 4);

const DECIMALS = ['NumericN', 'DecimalN'];
const MONEY = ['SmallMoney', 'Money', 'MoneyN'];

/** Codes of the types in a sql_variant */
const VARIANT_DECIMALS = [0x6A, 0x6C];
const VARIANT_MONEY = [0x3C, 0x7A];

/** The number in the bytes of a value, null for the other types */
function exactNumber (bytes: Buffer, type: string, scale: number): string | null {
   if (DECIMALS.includes(type)) return readDecimal(bytes.subarray(1), scale); // After the length
   if (MONEY.includes(type)) return readMoney(type === 'MoneyN' ? bytes.subarray(1) : bytes);
   if (type === 'Variant') {
      // Length (4 bytes), type, length of the properties, properties (precision and scale of a decimal)
      if (VARIANT_DECIMALS.includes(bytes[4])) return readDecimal(bytes.subarray(8), bytes[7]);
      if (VARIANT_MONEY.includes(bytes[4])) return readMoney(bytes.subarray(6));
   }
   return null;
}

/** A number where it has all the digits and the column has no scale to show; in a sql_variant as long as it's the same */
const withoutLoss = (text: string, value: number, type: string, scale: number) => {
   if (type === 'Variant') return String(value) === (text.includes('.') ? text.replace(/\.?0+$/, '') : text) ? value : text;
   return DECIMALS.includes(type) && !scale && Number.isSafeInteger(value) ? value : text;
};

export const withExactNumbers = (readValue: ReadValue): ReadValue => (buf, offset, metadata, options) => {
   // It checks that the bytes are all there, and tells where they end
   const result = readValue(buf, offset, metadata, options);
   if (typeof result.value === 'number') {
      const type = metadata.type.name;
      const text = exactNumber(buf.subarray(offset, result.offset), type, metadata.scale);
      if (text !== null) result.value = withoutLoss(text, result.value, type, metadata.scale);
   }
   return result;
};

let isInstalled = false;

/** Before the first query */
export function readExactNumbers () {
   if (isInstalled) return;
   isInstalled = true;
   valueParser.readValue = withExactNumbers(valueParser.readValue);
}
