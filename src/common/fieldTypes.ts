export const TEXT = [
   'CHAR',
   'VARCHAR',
   'CHARACTER',
   'CHARACTER VARYING',
   'NCHAR',
   'NVARCHAR',
   'SYSNAME'
];

export const LONG_TEXT = [
   'TEXT',
   'TINYTEXT',
   'MEDIUMTEXT',
   'LONGTEXT',
   'CLOB',
   'BLOB-TEXT',
   'NTEXT',
   'VARCHAR(MAX)',
   'NVARCHAR(MAX)'
];

/**
 * Text with its own syntax (MySQL/SQLite JSON, PostgreSQL JSON/JSONB/XML): edited in the editor modal
 * like LONG_TEXT, but not filled with random text by faker nor used as a label of foreign keys
 */
export const STRUCTURED_TEXT = [
   'JSON',
   'JSONB',
   'XML'
];

export const ARRAY = [
   'ARRAY',
   'ANYARRAY'
];

export const TEXT_SEARCH = [
   'TSVECTOR',
   'TSQUERY'
];

export const NUMBER = [
   'INT',
   'TINYINT',
   'SMALLINT',
   'MEDIUMINT',
   'BIGINT',
   'NUMERIC',
   'INTEGER',
   'SMALLSERIAL',
   'SERIAL',
   'BIGSERIAL',
   'OID',
   'XID',
   'INT64',
   'UTINYINT',
   'USMALLINT',
   'UINTEGER',
   'UBIGINT',
   'HUGEINT',
   'UHUGEINT'
];

export const FLOAT = [
   'FLOAT',
   'DECIMAL',
   'DOUBLE',
   'REAL',
   'DOUBLE PRECISION',
   'MONEY',
   'SMALLMONEY'
];

/** Approximate numbers: the digits of the others are written as they are */
export const DOUBLE = ['FLOAT', 'DOUBLE', 'REAL', 'DOUBLE PRECISION', 'FLOAT4', 'FLOAT8'];

export const IS_BIGINT = [
   'BIGINT',
   'BIGSERIAL',
   'DOUBLE PRECISION',
   'UBIGINT',
   'HUGEINT',
   'UHUGEINT'
];

export const BOOLEAN = [
   'BOOL',
   'BOOLEAN'
];

export const DATE = ['DATE'];

export const TIME = [
   'TIME',
   'TIME WITH TIME ZONE'
];

export const DATETIME = [
   'DATETIME',
   'TIMESTAMP',
   'TIMESTAMP WITHOUT TIME ZONE',
   'TIMESTAMP WITH TIME ZONE',
   'DATETIME2',
   'SMALLDATETIME',
   'DATETIMEOFFSET',
   'TIMESTAMP_S',
   'TIMESTAMP_MS',
   'TIMESTAMP_NS'
];

// Used to check datetime fields only
export const HAS_TIMEZONE = [
   'TIMESTAMP WITH TIME ZONE',
   'TIME WITH TIME ZONE',
   'DATETIMEOFFSET'
];

export const BLOB = [
   'BLOB',
   'TINYBLOB',
   'MEDIUMBLOB',
   'LONGBLOB',
   'LONG_BLOB',
   'BYTEA',
   'CHAR-BINARY',
   'VARBINARY',
   'VARBINARY(MAX)',
   'IMAGE'
];

export const BIT = [
   'BIT',
   'BIT VARYING'
];

export const BINARY = [
   'BINARY'
];

/** Arrays of floats (MySQL 9, MariaDB 11.7, SQL Server 2025), edited as their text: [1,2.5,3] */
export const VECTOR = ['VECTOR'];

export const UUID = [
   'UUID',
   'UNIQUEIDENTIFIER'
];

export const SPATIAL = [
   'POINT',
   'LINESTRING',
   'POLYGON',
   'GEOMETRY',
   'MULTIPOINT',
   'MULTILINESTRING',
   'MULTIPOLYGON',
   'GEOMCOLLECTION',
   'GEOMETRYCOLLECTION'
];

// Used to check multi spatial fields only
export const IS_MULTI_SPATIAL = [
   'MULTIPOINT',
   'MULTILINESTRING',
   'MULTIPOLYGON',
   'GEOMCOLLECTION',
   'GEOMETRYCOLLECTION'
];
