import hexToBinary, { HexChar } from 'common/libs/hexToBinary';

/** The bits of a value: PostgreSQL gives them as text, MySQL and MariaDB as bytes, with zeros before the first bit */
export const bitText = (value: string | ArrayLike<number>): string => typeof value === 'string'
   ? value
   : hexToBinary(Buffer.from(new Uint8Array(Object.values(value))).toString('hex') as unknown as HexChar[]);
