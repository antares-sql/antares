import { ColumnFacts, ColumnKind, Difference, ModelColumn } from 'common/interfaces/conversion';
import { ConversionRules, Customizations, ImportTypes } from 'common/interfaces/customizations';

import { textSize } from '../importTypes';

export interface TargetType {
   type: string;
   kind: ColumnKind;
   isFixed?: boolean;
   /** Stored apart from the row: it can't be indexed nor have a default in some engines */
   isLong?: boolean;
   /** Characters or bytes of a type with a length */
   length?: number;
   /** What changes, from the most important */
   change?: Pick<Difference, 'code' | 'level'>;
}

type Rules = Pick<Customizations, 'importTypes' | 'conversion'>;

const LOSSY = (code: Difference['code']): TargetType['change'] => ({ code, level: 'lossy' });
const ADAPTED = (code: Difference['code']): TargetType['change'] => ({ code, level: 'adapted' });

/** Digits before the point of a number written as a text */
export const integerDigits = (value: string | null | undefined): number => {
   if (!value) return 0;
   const [, digits, exponent] = /^[+-]?0*(\d*)(?:\.\d*)?(?:[eE]([+-]?\d+))?$/.exec(value.trim()) ?? [null, '', undefined];
   return Math.max(0, digits.length + Number(exponent ?? 0));
};

export function textType (types: ImportTypes, rules: ConversionRules['types'], length?: number, isExact = false): TargetType {
   const { type, maxLength } = types.text;
   if (maxLength === null) return { type, kind: 'text' };
   const size = length && (isExact ? length : textSize(length));
   return size && size <= maxLength
      ? { type: `${type}(${size})`, kind: 'text', length: size }
      : length && length <= maxLength ? { type: `${type}(${length})`, kind: 'text', length } : { type: rules.longText, kind: 'text', isLong: true };
}

function binaryType (types: ImportTypes, { binary }: ConversionRules['types'], length?: number): TargetType {
   return binary && length && length <= binary.maxLength
      ? { type: binary.type.replace('{length}', String(length)), kind: 'binary', length }
      : { type: types.blob, kind: 'binary', isLong: true };
}

function decimalType (types: ImportTypes, rules: ConversionRules['types'], column: Partial<ModelColumn>, facts: ColumnFacts): TargetType {
   const { decimal } = rules;
   const { maxPrecision, maxScale } = decimal;
   const sql = (precision: number, scale: number): TargetType => ({ type: `${decimal.type}(${precision},${scale})`, kind: 'decimal' });

   // A negative scale has zeros at its end, one over the precision has them after the point
   const declaredScale = Math.max(0, column.scale ?? 0);
   const precision = column.precision && Math.max(column.precision - Math.min(0, column.scale ?? 0), declaredScale);
   if (precision && precision <= maxPrecision && declaredScale <= maxScale) return sql(precision, declaredScale);

   const scale = precision ? declaredScale : facts.scale ?? Math.min(maxScale, Math.floor(maxPrecision / 3));
   const digits = integerDigits(facts.maxAbs);
   if (scale <= maxScale && digits + scale <= maxPrecision) return { ...sql(maxPrecision, scale), change: ADAPTED('digitsReduced') };

   // Sign, point and digits
   const length = (precision ?? digits + scale) + 2;
   return { ...textType(types, rules, length), change: LOSSY('numberAsText') };
}

/** Type of a column in the destination, for what is known of its values */
export function targetType (column: ModelColumn, facts: ColumnFacts, { importTypes: types, conversion }: Rules): TargetType {
   const rules = conversion.types;

   if (facts.mixed) {
      // Bytes among the texts: nothing else can hold them
      return column.kind === 'text'
         ? { ...binaryType(types, rules), change: LOSSY('mixedValues') }
         : { ...textType(types, rules), change: LOSSY('mixedValues') };
   }

   const withFraction = (type: string, fraction = conversion.fraction) => {
      const digits = Math.min(fraction, conversion.fraction);
      return conversion.explicitFraction && digits ? `${type}(${digits})` : type;
   };
   const fractionChange = (column.fraction ?? 0) > conversion.fraction ? LOSSY('fractionLost') : undefined;

   switch (column.kind) {
      case 'boolean':
         return facts.outside
            ? { type: rules.smallint, kind: 'integer', change: ADAPTED('typeAdapted') }
            : { type: `${types.boolean.type}${types.boolean.length ? `(${types.boolean.length})` : ''}`, kind: 'boolean', change: column.bytes ? ADAPTED('typeAdapted') : undefined };
      case 'integer': {
         // The next size has place for the ones without sign
         const bytes = column.unsigned ? column.bytes * 2 : column.bytes;
         if (bytes > 8) {
            const decimal = decimalType(types, rules, { precision: column.bytes === 8 ? 20 : 39, scale: 0 }, facts);
            return { ...decimal, change: decimal.change ?? ADAPTED('typeAdapted') };
         }
         return {
            type: bytes <= 2 ? rules.smallint : bytes <= 4 ? types.integer : types.bigint,
            kind: 'integer',
            change: column.unsigned || column.bytes === 1 ? ADAPTED('typeAdapted') : undefined
         };
      }
      case 'decimal':
         return decimalType(types, rules, column, facts);
      case 'float':
         return { type: column.isSingle ? rules.real : types.double, kind: 'float' };
      case 'text': {
         // Where the length is not checked a value can be longer
         const length = column.length && Math.max(column.length, facts.length ?? 0);
         if (column.isFixed && rules.char && length <= rules.char.maxLength)
            return { type: `${rules.char.type}(${length})`, kind: 'text', isFixed: true, length };
         return textType(types, rules, length, true);
      }
      case 'enum': {
         const length = Math.max(1, ...column.values.map(value => [...value].length));
         return { ...textType(types, rules, length, true), kind: 'enum', change: LOSSY('enumAsText') };
      }
      case 'uuid':
         return types.uuid ? { type: types.uuid, kind: 'uuid' } : { ...textType(types, rules, 36, true), change: ADAPTED('typeAdapted') };
      case 'json':
         return rules.json
            ? { type: rules.json, kind: 'json', isLong: true, change: column.isList ? LOSSY('typeAdapted') : undefined }
            : { ...textType(types, rules), change: column.isList ? LOSSY('typeAsText') : ADAPTED('typeAdapted') };
      case 'binary':
         return binaryType(types, rules, column.length);
      case 'date':
         return { type: types.date, kind: 'date' };
      case 'time':
         return facts.invalid
            ? { ...textType(types, rules, 32, true), change: LOSSY('typeAsText') }
            : { type: withFraction(types.time, column.fraction), kind: 'time', change: fractionChange };
      case 'timestamp':
         return { type: withFraction(types.timestamp, column.fraction), kind: 'timestamp', change: fractionChange };
      case 'timestamptz':
         return rules.timestamptz
            ? { type: withFraction(rules.timestamptz, column.fraction), kind: 'timestamptz', change: fractionChange }
            : { type: withFraction(types.timestamp, column.fraction), kind: 'timestamp', change: LOSSY('timeZoneLost') };
      case 'other':
         return { ...textType(types, rules, facts.length ?? undefined), change: LOSSY('typeAsText') };
   }
}
