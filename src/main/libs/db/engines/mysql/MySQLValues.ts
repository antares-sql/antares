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

/**
 * `typeCast` of the queries that read rows. To be given to each query, not to the connection: the driver
 * doesn't find that one when it reads again a result with the same columns, and it can't be sent to a worker
 */
export const exactDoubles = (field: MySQLField, next: () => unknown) =>
   field.type === 'DOUBLE' || field.type === 'FLOAT' ? readDouble(field) : next();
