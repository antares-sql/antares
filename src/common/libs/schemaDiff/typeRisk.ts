import { ClientCode } from 'common/interfaces/antares';
import { DiffRisk, DiffRiskReason } from 'common/interfaces/schemaDiff';
import { parseEnumValues } from 'common/libs/enumValues';

type Family = 'integer' | 'decimal' | 'float' | 'text' | 'enum' | 'date' | 'timestamp' | 'time' | 'plain' | 'other';

interface TypeFacts {
   family: Family;
   /** Type without its length */
   base: string;
   /** Characters, bytes of an integer or of a float */
   size: number;
   /** Digits after the point, also of the seconds */
   scale: number;
   isUnsigned: boolean;
}

const INTEGERS: Record<string, number> = {
   tinyint: 1, utinyint: 1, int1: 1, smallint: 2, usmallint: 2, int2: 2, mediumint: 3, int: 4, integer: 4, uinteger: 4, int4: 4, bigint: 8, ubigint: 8, int8: 8, hugeint: 16, uhugeint: 16, int128: 16
};
const INTEGER_DIGITS: Record<number, number> = { 1: 3, 2: 5, 3: 8, 4: 10, 8: 20, 16: 39 };
const FLOATS: Record<string, number> = { real: 4, float4: 4, float: 4, double: 8, 'double precision': 8, float8: 8 };
const TEXTS: Record<string, number> = { tinytext: 255, text: Infinity, mediumtext: 2 ** 24, longtext: Infinity, string: Infinity, ntext: Infinity, clob: Infinity, citext: Infinity };
const CHARACTERS = /^(?:n|national )?(?:var)?char(?:acter)?(?: varying|2)?$/;
/** Always written as text without losing anything */
const PLAIN = ['uuid', 'uniqueidentifier', 'boolean', 'bool', 'bit', 'json', 'jsonb', 'inet', 'interval'];

function factsOf (client: ClientCode, type: string): TypeFacts {
   const isMySQL = client === 'mysql' || client === 'maria';
   const text = type.trim().toLowerCase();
   const facts = (family: Family, base: string, size = 0, scale = 0): TypeFacts => ({ family, base, size, scale, isUnsigned: / unsigned\b/.test(text) || /^u\w*int/.test(base) });
   if (/\[\d*\]$/.test(text)) return facts('other', text);
   if (/^(?:enum|set)\s*\(/.test(text)) return facts('enum', type.trim());

   const [, name, args, rest] = /^([a-z][\w ]*?)\s*(?:\(([^)]*)\))?((?: [a-z][\w ]*)?)$/.exec(text.replace(/ (?:unsigned|zerofill)\b/g, '')) ?? [];
   if (!name) return facts('other', text);
   const base = `${name}${rest}`;
   const [first, second] = (args ?? '').split(',').map(arg => arg.trim() === 'max' ? Infinity : arg.trim() ? Number(arg) : undefined);

   if (INTEGERS[base]) return facts('integer', base, INTEGERS[base]);
   if (FLOATS[base]) return facts('float', base, client === 'mssql' && base === 'float' ? (first <= 24 ? 4 : 8) : FLOATS[base]);
   if (/^(?:decimal|numeric|dec|fixed)$/.test(base)) {
      if (first !== undefined) return facts('decimal', 'decimal', first, second ?? 0);
      return client === 'pg' ? facts('decimal', 'decimal', Infinity, Infinity) : facts('decimal', 'decimal', isMySQL ? 10 : 18, client === 'duckdb' ? 3 : 0);
   }
   if (base === 'blob sub_type text') return facts('text', 'text', Infinity);
   if (TEXTS[base]) return facts('text', 'text', isMySQL && base === 'text' ? 65535 : TEXTS[base]);
   if (CHARACTERS.test(base)) return facts('text', base.startsWith('n') ? 'ntext' : 'text', first ?? (base.includes('var') ? Infinity : 1));
   if (base === 'date') return facts('date', base);
   if (/^(?:timestamp|datetime|datetime2)\b/.test(base)) return facts('timestamp', base, 0, first ?? (isMySQL ? 0 : client === 'mssql' ? (base === 'datetime' ? 3 : 7) : 6));
   if (/^time\b/.test(base)) return facts('time', base, 0, first ?? (isMySQL ? 0 : client === 'mssql' ? 7 : 6));
   return facts(PLAIN.includes(base) ? 'plain' : 'other', base);
}

export interface Risk { risk: Exclude<DiffRisk, 'safe'>; reason: DiffRiskReason }

const SHORTER: Risk = { risk: 'mayFail', reason: 'shorterType' };
const LOSSY: Risk = { risk: 'losesData', reason: 'lossyConversion' };

/** What can happen to the values of a column when its type changes, null if they stay the same. What is not known is told as lossy */
export function typeRisk (client: ClientCode, from: string, to: string): Risk | null {
   const old = factsOf(client, from);
   const wanted = factsOf(client, to);
   const isSmaller = (isTrue: boolean) => isTrue ? SHORTER : null;

   if (wanted.family === 'text') {
      // A Unicode text in one that is not: SQL Server replaces the letters it doesn't have
      if (old.family === 'text') return client === 'mssql' && old.base === 'ntext' && wanted.base === 'text' ? LOSSY : isSmaller(wanted.size < old.size);
      if (old.family === 'other') return LOSSY;
      return isSmaller(wanted.size < 64);
   }

   switch (`${old.family} ${wanted.family}`) {
      case 'integer integer':
         if (old.isUnsigned === wanted.isUnsigned) return isSmaller(wanted.size < old.size);
         return isSmaller(wanted.isUnsigned || wanted.size <= old.size);
      case 'integer decimal': return isSmaller(wanted.size !== Infinity && wanted.size - wanted.scale < INTEGER_DIGITS[old.size]);
      case 'integer float': return old.size < wanted.size ? null : LOSSY;
      case 'decimal decimal':
         if (wanted.scale < old.scale) return LOSSY;
         return isSmaller(wanted.size !== Infinity && wanted.size - wanted.scale < old.size - old.scale);
      case 'decimal integer': return old.scale ? LOSSY : isSmaller(INTEGER_DIGITS[wanted.size] <= old.size);
      case 'float float': return wanted.size < old.size ? LOSSY : null;
      case 'enum enum': {
         const values = parseEnumValues(to);
         return isSmaller(parseEnumValues(from).some(value => !values.includes(value)));
      }
      case 'date timestamp': return null;
      case 'timestamp timestamp':
      case 'time time': return old.base === wanted.base && wanted.scale >= old.scale ? null : LOSSY;
      default: return LOSSY;
   }
}

/** What a value needs to stay the same in the new type. The bounds are of the values that fit */
export type TypeLimit =
   { length: number; isBytes: boolean; /** Of a text, not of a number written as one */ isText: boolean } |
   { min: string; max: string } |
   { values: string[] };

function integerBounds (client: ClientCode, { base, size, isUnsigned }: TypeFacts): TypeLimit {
   const bits = BigInt(size * 8);
   if (isUnsigned || (client === 'mssql' && base === 'tinyint')) return { min: '0', max: String(2n ** bits - 1n) };
   return { min: String(-(2n ** (bits - 1n))), max: String(2n ** (bits - 1n) - 1n) };
}

/** Which values a type change stops for (`shorterType`), null if it's not known */
export function typeLimit (client: ClientCode, from: string, to: string): TypeLimit | null {
   const old = factsOf(client, from);
   const wanted = factsOf(client, to);
   switch (wanted.family) {
      case 'text': {
         if (!Number.isFinite(wanted.size)) return null;
         const isBytes = client === 'mssql' ? wanted.base === 'text' : (client === 'mysql' || client === 'maria') && /text$/i.test(to.trim());
         return { length: wanted.size, isBytes, isText: old.family === 'text' };
      }
      case 'integer': return ['integer', 'decimal'].includes(old.family) ? integerBounds(client, wanted) : null;
      case 'decimal': {
         if (!['integer', 'decimal'].includes(old.family) || !Number.isFinite(wanted.size)) return null;
         const max = ['9'.repeat(wanted.size - wanted.scale) || '0', '9'.repeat(wanted.scale)].filter(Boolean).join('.');
         return { min: `-${max}`, max };
      }
      case 'enum': return old.family === 'enum' && /^enum/i.test(to.trim()) ? { values: parseEnumValues(to) } : null;
      default: return null;
   }
}
