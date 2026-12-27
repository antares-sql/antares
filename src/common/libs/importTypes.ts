import { FLOAT, NUMBER } from '../fieldTypes';
import { TableField } from '../interfaces/antares';
import { ImportTypes } from '../interfaces/customizations';

/** A column of a table created from a file: its type in the engine, editable before creating it */
export interface ImportColumn {
   name: string;
   type: string;
   /** Length of texts, precision of decimals */
   length?: number;
   scale?: number;
}

/** Lengths offered to texts, from the longest value of the file */
const TEXT_SIZES = [255, 1000, 4000, 8000, 16000];

const NESTED = /^(?:STRUCT|MAP|UNION)\b|\[\d*\]$|^JSON$/;

/** Length for a text whose longest value is known, undefined over the longest one */
export const textSize = (longest: number) => TEXT_SIZES.find(size => size >= longest);

/** Lists, structs, maps (and JSON): imported as JSON text where the engine has no such type */
export const isNestedType = (duckType: string) => NESTED.test(duckType.trim().toUpperCase());

function textType ({ text }: ImportTypes, maxLength?: number): Omit<ImportColumn, 'name'> {
   if (text.maxLength === null) return { type: text.type };
   const size = textSize(maxLength ?? 0);
   return size && size <= text.maxLength ? { type: text.type, length: size } : { type: text.long };
}

/**
 * The type of the engine (`types`: its customization `importTypes`) for a column DuckDB read from a file.
 * `maxLength`: longest value of the column in the file, to size the texts.
 */
export function importColumnType (types: ImportTypes, duckType: string, maxLength?: number): Omit<ImportColumn, 'name'> {
   const type = duckType.trim().toUpperCase();

   if (isNestedType(type)) return { type: types.json ?? duckType };

   const decimal = /^DECIMAL\((\d+),\s*(\d+)\)$/.exec(type);
   if (decimal) {
      const length = Math.min(Number(decimal[1]), types.decimal.maxPrecision);
      return { type: types.decimal.type, length, scale: Math.min(Number(decimal[2]), length) };
   }

   switch (type) {
      case 'TINYINT': case 'SMALLINT': case 'INTEGER': case 'UTINYINT': case 'USMALLINT':
         return { type: types.integer };
      case 'BIGINT': case 'UINTEGER': case 'UBIGINT': case 'HUGEINT': case 'UHUGEINT':
         return { type: types.bigint };
      case 'FLOAT': case 'DOUBLE':
         return { type: types.double };
      case 'BOOLEAN':
         return { ...types.boolean };
      case 'DATE':
         return { type: types.date };
      case 'TIME':
         return { type: types.time };
      case 'TIMESTAMP': case 'TIMESTAMP_S': case 'TIMESTAMP_MS': case 'TIMESTAMP_NS':
         return { type: types.timestamp };
      case 'TIMESTAMP WITH TIME ZONE': case 'TIMESTAMPTZ':
         return { type: types.timestamptz };
      case 'UUID':
         return types.uuid ? { type: types.uuid } : textType(types, 36);
      case 'BLOB':
         return { type: types.blob };
      default:
         return textType(types, maxLength);
   }
}

/** The column as a field of the new table: nullable, without default (values come from the file) */
export function importTableField (schema: string, table: string, { name, type, length, scale }: ImportColumn): TableField {
   const isNumber = scale !== undefined || [...NUMBER, ...FLOAT].includes(type);
   return {
      name,
      type,
      schema,
      table,
      alias: name,
      tableAlias: table,
      orgTable: table,
      orgName: name,
      nullable: true,
      unsigned: false,
      zerofill: false,
      default: null,
      numLength: isNumber ? length : undefined,
      numScale: isNumber ? scale ?? null : null,
      charLength: isNumber ? undefined : length
   };
}
