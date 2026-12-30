import { readMySQLSpatial } from 'common/libs/spatial';

/** Column of a row as mysql2 gives it to `typeCast` */
export interface MySQLField {
   type: string;
   extendedFormat?: string;
   string: (encoding?: string) => string | null;
   buffer: () => Buffer | null;
}

/** The driver adds up the digits of a number by itself, and the last of 16 or 17 can change */
export const readDouble = (field: Pick<MySQLField, 'string'>) => {
   const text = field.string();
   return text === null ? null : Number(text);
};

/** MariaDB has JSON as a text with a format */
const isJson = (field: MySQLField) => field.type === 'JSON' || field.extendedFormat === 'json';

/** The text of the server: parsed by the driver, its numbers would lose digits. Only a number alone is one, if it loses nothing */
const readJson = (field: MySQLField) => {
   const text = field.string('utf8');
   return text !== null && String(Number(text)) === text && Number.isFinite(Number(text)) ? Number(text) : text;
};

/** The driver leaves out the reference system, and a list of points is the same as a line. What has no text stays as bytes */
const readSpatial = (field: MySQLField) => {
   const bytes = field.buffer();
   return bytes?.length ? readMySQLSpatial(bytes) ?? bytes : null;
};

/**
 * `typeCast` of the queries that read rows. To be given to each query, not to the connection: the driver
 * doesn't find that one when it reads again a result with the same columns, and it can't be sent to a worker
 */
export const exactValues = (field: MySQLField, next: () => unknown) => {
   if (field.type === 'GEOMETRY') return readSpatial(field);
   if (isJson(field)) return readJson(field);
   return field.type === 'DOUBLE' || field.type === 'FLOAT' ? readDouble(field) : next();
};
