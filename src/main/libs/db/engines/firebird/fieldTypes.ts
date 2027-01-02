/** Type of a column, parameter or domain (RDB$FIELDS) */
export interface FieldType {
   type: number;
   subType: number | null;
   length: number | null;
   charLength: number | null;
   precision: number | null;
   scale: number | null;
   charset: string | null;
   collation: string | null;
}

const TYPE_NAMES: Record<number, string> = {
   7: 'SMALLINT',
   8: 'INTEGER',
   16: 'BIGINT',
   26: 'INT128',
   10: 'FLOAT',
   11: 'DOUBLE PRECISION',
   27: 'DOUBLE PRECISION',
   12: 'DATE',
   13: 'TIME',
   35: 'TIMESTAMP',
   28: 'TIME WITH TIME ZONE',
   29: 'TIMESTAMP WITH TIME ZONE',
   23: 'BOOLEAN',
   24: 'DECFLOAT(16)',
   25: 'DECFLOAT(34)'
};
export const INTEGER_TYPES = [7, 8, 16, 26];
const DEFAULT_PRECISION: Record<number, number> = { 7: 4, 8: 9, 16: 18, 26: 38 };
export const BLOB_TYPE = 261;

/** Columns of a type definition, for queries on RDB$FIELDS aliased f */
export const FIELD_TYPE_COLUMNS = `
   f.RDB$FIELD_TYPE AS "type",
   f.RDB$FIELD_SUB_TYPE AS "subType",
   f.RDB$FIELD_LENGTH AS "length",
   f.RDB$CHARACTER_LENGTH AS "charLength",
   f.RDB$FIELD_PRECISION AS "precision",
   f.RDB$FIELD_SCALE AS "scale",
   TRIM(cs.RDB$CHARACTER_SET_NAME) AS "charset"`;

/** SQL type of a column, parameter or domain. `hasCharset`: with its character set */
export function typeSql (field: FieldType, hasCharset = true) {
   const { type, subType, scale, charset } = field;

   if (INTEGER_TYPES.includes(type) && (subType === 1 || subType === 2 || scale < 0))
      return `${subType === 2 ? 'DECIMAL' : 'NUMERIC'}(${field.precision || DEFAULT_PRECISION[type]}, ${-scale})`;

   if (TYPE_NAMES[type]) return TYPE_NAMES[type];

   const charsetSql = charset && hasCharset ? ` CHARACTER SET ${charset}` : '';
   const length = field.charLength ?? field.length;

   switch (type) {
      case 14: return `CHAR(${length})${charsetSql}`;
      case 37: return `VARCHAR(${length})${charsetSql}`;
      case 40: return `CSTRING(${length})${charsetSql}`;
      case BLOB_TYPE:
         if (subType === 1) return `BLOB SUB_TYPE TEXT${charsetSql}`;
         if (!subType) return 'BLOB SUB_TYPE BINARY';
         return `BLOB SUB_TYPE ${subType}`;
      default:
         throw new Error(`Unsupported Firebird type: ${type}`);
   }
}

/** Precision and scale of a number with them (10,2), or characters of a text: the length in bytes depends on the character set */
export function typeLength ({ type, subType, length, charLength, precision, scale }: FieldType): string | number | null {
   if (INTEGER_TYPES.includes(type) && (subType === 1 || subType === 2))
      return `${precision || DEFAULT_PRECISION[type]},${-scale}`;
   return [14, 37, 40].includes(type) ? charLength ?? length : null;
}

/** Type of a parameter of a procedure (RDB$PROCEDURE_PARAMETERS): its own, or the one of a domain or of a column */
export interface ParameterType extends FieldType {
   source: string;
   mechanism: number | null;
   relation: string | null;
   field: string | null;
   notnull: number | null;
}

/** Type of a parameter as it was declared, with NOT NULL: a collation can only follow it. `quote` writes the names */
export function parameterTypeSql (parameter: ParameterType, quote: (name: string) => string) {
   const { source, mechanism, relation, field, notnull, collation, charset } = parameter;
   const notNull = notnull ? ' NOT NULL' : '';
   if (relation && field) return `TYPE OF COLUMN ${quote(relation)}.${quote(field)}${notNull}`;
   if (!source.startsWith('RDB$')) return `${mechanism === 1 ? 'TYPE OF ' : ''}${quote(source)}${notNull}`;
   return `${typeSql(parameter)}${notNull}${collation && collation !== charset ? ` COLLATE ${collation}` : ''}`;
}

/** Default value without the keyword the server keeps with it: DEFAULT 1, = 1 */
export const defaultExpression = (source: string) => source.trim().replace(/^(?:DEFAULT\b|=)/i, '').trim();

/** RDB$SQL_SECURITY (Firebird 4+) of procedures, triggers and tables: without a value nothing was declared */
export const sqlSecurity = (value: boolean | null) => value === null || value === undefined ? undefined : value ? 'DEFINER' : 'INVOKER';

/** BEFORE INSERT OR UPDATE, AFTER DELETE, ON CONNECT... from RDB$TRIGGER_TYPE */
export function triggerEvent (type: number) {
   const databaseEvents: Record<number, string> = {
      8192: 'ON CONNECT',
      8193: 'ON DISCONNECT',
      8194: 'ON TRANSACTION START',
      8195: 'ON TRANSACTION COMMIT',
      8196: 'ON TRANSACTION ROLLBACK'
   };
   if (type >= 8192) return databaseEvents[type] ?? null;

   // DML triggers: (type + 1) holds the phase in bit 0 and up to three events in 2-bit slots
   const events = [1, 3, 5]
      .map(shift => ((type + 1) >> shift) & 3)
      .filter(Boolean)
      .map(slot => ['', 'INSERT', 'UPDATE', 'DELETE'][slot]);

   return `${type % 2 ? 'BEFORE' : 'AFTER'} ${events.join(' OR ')}`;
}
