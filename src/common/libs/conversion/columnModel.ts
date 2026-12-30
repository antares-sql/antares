import { ClientCode, TableField } from 'common/interfaces/antares';
import { ColumnCheck, ModelColumn } from 'common/interfaces/conversion';

import { parseDefault } from './defaults';

/** A column as the clients describe it. `baseType`: the type under a domain or an alias of the user */
export type SourceField = Pick<TableField, 'name' | 'type'> & Partial<TableField> & { baseType?: string };

type Description = Pick<ModelColumn, 'kind'> & Partial<Omit<ModelColumn, 'name' | 'type' | 'nullable'>>;
type Describe = (field: SourceField) => Description;

const number = (value: unknown) => value === null || value === undefined || value === '' || isNaN(Number(value)) ? undefined : Number(value);

const integer = (bytes: number, unsigned = false): Describe => field => ({ kind: 'integer', bytes, unsigned: unsigned || !!field.unsigned });
const decimal = (precision?: number, scale = 0): Describe => field => precision
   ? { kind: 'decimal', precision, scale }
   : { kind: 'decimal', precision: number(field.numPrecision) || number(field.numLength), scale: number(field.numScale) ?? 0 };
const float = (isSingle = false): Describe => () => ({ kind: 'float', isSingle });
const text = (length?: number): Describe => () => ({ kind: 'text', length });
const varchar: Describe = field => ({ kind: 'text', length: number(field.charLength) || undefined });
const char: Describe = field => ({ kind: 'text', length: number(field.charLength) || 1, isFixed: true });
const binary: Describe = field => ({ kind: 'binary', length: number(field.charLength) || undefined });
const blob: Describe = () => ({ kind: 'binary' });
const other: Describe = () => ({ kind: 'other' });
const kind = (value: ModelColumn['kind']): Describe => () => ({ kind: value });
/** `fraction`: digits when the column doesn't tell them */
const time = (value: 'time' | 'timestamp' | 'timestamptz', fraction: number): Describe => field => ({ kind: value, fraction: number(field.datePrecision) ?? fraction });

const each = (names: string[], describe: Describe) => Object.fromEntries(names.map(name => [name, describe]));

/** Labels of an ENUM, as SQL texts with a comma between them */
export function parseLabels (list: string): string[] {
   return [...list.matchAll(/'((?:[^'\\]|''|\\.)*)'/gs)].map(([, label]) => label.replace(/''|\\(.)/gs, (match, escaped) => escaped ?? '\''));
}

/** As `parseLabels`, where the backslash is a character like the others */
const parsePlainLabels = (list: string) => [...list.matchAll(/'((?:[^']|'')*)'/gs)].map(([, label]) => label.replaceAll('\'\'', '\''));

const mysql: Record<string, Describe> = {
   // The only way MySQL has to write a boolean: the rows tell if it is one
   TINYINT: field => Number(field.numLength) === 1 && !field.unsigned
      ? { kind: 'boolean', checks: ['boolean'], bytes: 1 }
      : { kind: 'integer', bytes: 1, unsigned: !!field.unsigned },
   SMALLINT: integer(2),
   MEDIUMINT: integer(4),
   INT: integer(4),
   BIGINT: integer(8),
   YEAR: () => ({ kind: 'integer', bytes: 2 }),
   BIT: field => Number(field.numLength) === 1 ? { kind: 'boolean' } : { kind: 'other', length: number(field.numLength) },
   DECIMAL: decimal(),
   FLOAT: float(true),
   DOUBLE: float(),
   CHAR: char,
   VARCHAR: varchar,
   ...each(['TINYTEXT'], text(255)),
   ...each(['TEXT', 'MEDIUMTEXT', 'LONGTEXT'], text()),
   JSON: kind('json'),
   UUID: kind('uuid'),
   ...each(['BINARY', 'VARBINARY'], binary),
   ...each(['TINYBLOB', 'BLOB', 'MEDIUMBLOB', 'LONGBLOB'], blob),
   DATE: () => ({ kind: 'date', checks: ['invalid'] }),
   TIME: field => ({ ...time('time', 0)(field), checks: ['invalid'] }),
   DATETIME: field => ({ ...time('timestamp', 0)(field), checks: ['invalid'] }),
   // An instant: the server keeps it in UTC
   TIMESTAMP: field => ({ ...time('timestamptz', 0)(field), checks: ['invalid'] }),
   ENUM: field => ({ kind: 'enum', values: parseLabels(field.enumValues ?? ''), checks: ['invalid'] }),
   ...each([
      'SET', 'VECTOR', 'INET4', 'INET6',
      'POINT', 'LINESTRING', 'POLYGON', 'GEOMETRY', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMCOLLECTION', 'GEOMETRYCOLLECTION'
   ], other)
};

const postgresql: Record<string, Describe> = {
   ...each(['SMALLINT', 'SMALLSERIAL'], integer(2)),
   ...each(['INTEGER', 'SERIAL'], integer(4)),
   ...each(['BIGINT', 'BIGSERIAL', 'OID'], integer(8)),
   ...each(['NUMERIC', 'DECIMAL'], field => ({
      kind: 'decimal',
      // Also with a precision it can be NaN
      checks: ['invalid'],
      ...(number(field.numPrecision) ? { precision: number(field.numPrecision), scale: number(field.numScale) ?? 0 } : {})
   })),
   REAL: () => ({ kind: 'float', isSingle: true, checks: ['invalid'] }),
   'DOUBLE PRECISION': () => ({ kind: 'float', checks: ['invalid'] }),
   MONEY: decimal(19, 2),
   'CHARACTER VARYING': varchar,
   CHARACTER: char,
   TEXT: text(),
   '"CHAR"': text(4),
   NAME: text(63),
   BYTEA: blob,
   'TIMESTAMP WITHOUT TIME ZONE': field => ({ ...time('timestamp', 6)(field), checks: ['invalid'] }),
   'TIMESTAMP WITH TIME ZONE': field => ({ ...time('timestamptz', 6)(field), checks: ['invalid'] }),
   DATE: () => ({ kind: 'date', checks: ['invalid'] }),
   'TIME WITHOUT TIME ZONE': field => ({ ...time('time', 6)(field), checks: ['invalid'] }),
   BOOLEAN: kind('boolean'),
   UUID: kind('uuid'),
   JSON: kind('json'),
   JSONB: kind('json'),
   ...each([
      'TIME WITH TIME ZONE', 'INTERVAL', 'POINT', 'LINE', 'LSEG', 'BOX', 'PATH', 'POLYGON', 'CIRCLE', 'CIDR', 'INET', 'MACADDR', 'MACADDR8',
      'BIT', 'BIT VARYING', 'TSVECTOR', 'TSQUERY', 'XML', 'JSONPATH'
   ], other)
};

/** Length and scale of a type written by the user: DECIMAL(10,2) comes as "10,2" */
const declaredSize = (field: SourceField) => {
   const [length, scale] = String(field.numLength ?? field.charLength ?? '').split(',').map(part => number(part.trim()));
   return { length: length || undefined, scale };
};

/** Any value can be in any column: the declared type is right only if the rows agree */
const declared = (describe: Describe, ...checks: ColumnCheck[]): Describe => field => ({ ...describe(field), checks: ['mixed', ...checks] });
const sqliteText = (isFixed = false) => declared(field => ({ kind: 'text', length: declaredSize(field).length, isFixed: isFixed && !!declaredSize(field).length }));
const sqliteDecimal = declared(field => {
   const { length, scale } = declaredSize(field);
   return length ? { kind: 'decimal', precision: length, scale: scale ?? 0 } : { kind: 'float' };
});

const sqlite: Record<string, Describe> = {
   ...each(['INT', 'INTEGER', 'INTEGER UNSIGNED', 'BIGINT'], declared(field => ({ kind: 'integer', bytes: 8, isIdentity: field.isIdentity }) as Description)),
   ...each(['NUMERIC', 'DECIMAL'], sqliteDecimal),
   ...each(['BOOLEAN', 'BOOL'], declared(kind('boolean'))),
   ...each(['FLOAT', 'REAL', 'DOUBLE', 'DOUBLE PRECISION'], declared(float())),
   CHAR: sqliteText(true),
   ...each(['VARCHAR', 'TEXT', 'NVARCHAR', 'CLOB'], sqliteText()),
   JSON: declared(kind('json')),
   BLOB: declared(blob),
   NONE: declared(blob),
   DATE: declared(kind('date')),
   TIME: declared(time('time', 6)),
   ...each(['DATETIME', 'TIMESTAMP'], declared(time('timestamp', 6)))
};

/** The rules SQLite itself uses for the types it doesn't know */
const sqliteAffinity = (type: string) => {
   if (type.includes('INT')) return sqlite.INTEGER;
   if (/CHAR|CLOB|TEXT/.test(type)) return sqlite.TEXT;
   if (type.includes('BLOB') || !type) return sqlite.BLOB;
   if (/REAL|FLOA|DOUB/.test(type)) return sqlite.REAL;
   return sqlite.NUMERIC;
};

const isOctets = (field: SourceField) => field.charset === 'OCTETS';

const firebird: Record<string, Describe> = {
   SMALLINT: integer(2),
   INTEGER: integer(4),
   BIGINT: integer(8),
   INT128: integer(16),
   ...each(['DECIMAL', 'NUMERIC'], decimal()),
   FLOAT: float(true),
   'DOUBLE PRECISION': float(),
   CHAR: field => isOctets(field) ? binary(field) : char(field),
   VARCHAR: field => isOctets(field) ? binary(field) : varchar(field),
   ...each(['CHAR-BINARY', 'VARBINARY'], binary),
   'BLOB-TEXT': text(),
   BLOB: blob,
   DATE: kind('date'),
   TIME: () => ({ kind: 'time', fraction: 4 }),
   TIMESTAMP: () => ({ kind: 'timestamp', fraction: 4 }),
   'TIMESTAMP WITH TIME ZONE': () => ({ kind: 'timestamptz', fraction: 4 }),
   BOOLEAN: kind('boolean'),
   ...each(['TIME WITH TIME ZONE', 'DECFLOAT', 'DECFLOAT(16)', 'DECFLOAT(34)'], other)
};

const sqlserver: Record<string, Describe> = {
   TINYINT: integer(1, true),
   SMALLINT: integer(2),
   INT: integer(4),
   BIGINT: integer(8),
   BIT: kind('boolean'),
   ...each(['DECIMAL', 'NUMERIC'], decimal()),
   MONEY: decimal(19, 4),
   SMALLMONEY: decimal(10, 4),
   FLOAT: field => ({ kind: 'float', isSingle: !!field.numPrecision && Number(field.numPrecision) <= 24 }),
   REAL: float(true),
   ...each(['CHAR', 'NCHAR'], char),
   ...each(['VARCHAR', 'NVARCHAR'], varchar),
   SYSNAME: text(128),
   ...each(['VARCHAR(MAX)', 'NVARCHAR(MAX)', 'TEXT', 'NTEXT'], text()),
   JSON: kind('json'),
   ...each(['BINARY', 'VARBINARY'], binary),
   ...each(['VARBINARY(MAX)', 'IMAGE'], blob),
   ...each(['ROWVERSION', 'TIMESTAMP'], () => ({ kind: 'binary', length: 8 })),
   DATE: kind('date'),
   TIME: time('time', 7),
   DATETIME: () => ({ kind: 'timestamp', fraction: 3 }),
   SMALLDATETIME: () => ({ kind: 'timestamp', fraction: 0 }),
   DATETIME2: time('timestamp', 7),
   DATETIMEOFFSET: time('timestamptz', 7),
   UNIQUEIDENTIFIER: kind('uuid'),
   ...each(['XML', 'SQL_VARIANT', 'HIERARCHYID', 'GEOMETRY', 'GEOGRAPHY', 'VECTOR'], other)
};

const list: Describe = () => ({ kind: 'json', isList: true });

const duckdb: Record<string, Describe> = {
   TINYINT: integer(1),
   SMALLINT: integer(2),
   INTEGER: integer(4),
   BIGINT: integer(8),
   HUGEINT: integer(16),
   UTINYINT: integer(1, true),
   USMALLINT: integer(2, true),
   UINTEGER: integer(4, true),
   UBIGINT: integer(8, true),
   UHUGEINT: integer(16, true),
   DECIMAL: decimal(),
   FLOAT: () => ({ kind: 'float', isSingle: true, checks: ['invalid'] }),
   DOUBLE: () => ({ kind: 'float', checks: ['invalid'] }),
   VARCHAR: text(),
   JSON: kind('json'),
   UUID: kind('uuid'),
   BLOB: blob,
   BOOLEAN: kind('boolean'),
   DATE: () => ({ kind: 'date', checks: ['invalid'] }),
   TIME: () => ({ kind: 'time', fraction: 6, checks: ['invalid'] }),
   TIMESTAMP: () => ({ kind: 'timestamp', fraction: 6, checks: ['invalid'] }),
   TIMESTAMP_S: () => ({ kind: 'timestamp', fraction: 0, checks: ['invalid'] }),
   TIMESTAMP_MS: () => ({ kind: 'timestamp', fraction: 3, checks: ['invalid'] }),
   TIMESTAMP_NS: () => ({ kind: 'timestamp', fraction: 9, checks: ['invalid'] }),
   'TIMESTAMP WITH TIME ZONE': () => ({ kind: 'timestamptz', fraction: 6, checks: ['invalid'] }),
   ...each(['INTERVAL', 'BITSTRING', 'BIT', 'TIME WITH TIME ZONE', 'TIME_NS', 'GEOMETRY', 'VARIANT'], other)
};

/** Types of each engine: the ones missing are read as text. A type added to the app must be added here too */
export const sourceTypes: Record<ClientCode, Record<string, Describe>> = {
   mysql, maria: mysql, pg: postgresql, sqlite, firebird, mssql: sqlserver, duckdb
};

const baseTypeOf = (field: SourceField) => (field.baseType ?? field.type ?? '').trim().toUpperCase();

function describe (client: ClientCode, field: SourceField): Description {
   const type = baseTypeOf(field);

   if (field.isArray) return list(field);
   if (client === 'duckdb') {
      if (/\[\d*\]$|^(?:STRUCT|MAP|UNION)\b/.test(type)) return list(field);
      const labels = /^ENUM\((.*)\)$/is.exec(field.type);
      if (labels) return { kind: 'enum', values: parsePlainLabels(labels[1]) };
   }
   if (client === 'pg' && field.enumValues) return { kind: 'enum', values: parsePlainLabels(field.enumValues) };

   const known = sourceTypes[client][type] ?? (client === 'sqlite' ? sqliteAffinity(type) : other);
   return known(field);
}

/** Type of a column as the user knows it: DECIMAL(10,2), INT UNSIGNED */
export function typeLabel (field: SourceField, { kind, length, precision, scale }: Partial<ModelColumn> = {}): string {
   if (field.isArray) return `${field.type}[]`;
   const isFixed = /\(|\bMAX\b/.test(field.type);
   const size = isFixed
      ? ''
      : kind === 'decimal' && precision && /DEC|NUM/i.test(field.type)
         ? `(${precision}${scale ? `,${scale}` : ''})`
         : ['text', 'binary'].includes(kind) && length && number(field.charLength) === length ? `(${length})` : '';
   const isOneDigit = field.type.toUpperCase() === 'TINYINT' && Number(field.numLength) === 1;
   return `${field.type}${isOneDigit ? '(1)' : size}${field.unsigned ? ' UNSIGNED' : ''}`;
}

/** The common description of a column of an engine */
export function columnModel (client: ClientCode, field: SourceField): ModelColumn {
   const { isIdentity, ...description } = describe(client, field) as Description & { isIdentity?: boolean };
   const isInteger = description.kind === 'integer' || (description.kind === 'boolean' && !!description.bytes);
   // A sequence of its own: serial in PostgreSQL, the default of a column in DuckDB
   const isSequence = isInteger && ['pg', 'duckdb'].includes(client) && /^nextval\(/i.test(field.default ?? '');
   const autoIncrement = !!field.autoIncrement || !!field.isIdentity || !!isIdentity || isSequence;
   const isGenerated = !!field.generated || !!field.isSystemValue;

   const hasNoCharset = client === 'firebird' && description.kind === 'text' && field.charset === 'NONE';

   const value = autoIncrement || isGenerated ? undefined : parseDefault(client, field.default);
   return {
      name: field.name,
      type: typeLabel(field, description),
      baseType: baseTypeOf(field),
      ...description,
      ...(hasNoCharset ? { hasNoCharset, checks: ['invalid'] as ColumnCheck[] } : {}),
      nullable: !!field.nullable,
      ...(value && value.kind !== 'null' ? { default: value } : {}),
      ...(autoIncrement ? { autoIncrement } : {}),
      ...(isGenerated ? { isGenerated } : {}),
      ...(field.onUpdate ? { hasOnUpdate: true } : {}),
      ...(field.comment ? { comment: field.comment } : {})
   };
}
