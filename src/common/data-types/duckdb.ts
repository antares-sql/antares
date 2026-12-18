import { TypeInformations, TypesGroup } from 'common/interfaces/antares';

const type = (name: string, options: Partial<TypeInformations> = {}): TypeInformations => ({
   name,
   length: false,
   scale: false,
   collation: false,
   unsigned: false,
   zerofill: false,
   ...options
});

/**
 * DuckDB types, with the names the server uses (`duckdb_columns().data_type`).
 * VARCHAR has no length: `VARCHAR(20)` is accepted but not enforced nor stored.
 * Any other type (ENUM, STRUCT, MAP, nested lists...) keeps its full definition as name.
 */
export default [
   {
      group: 'integer',
      types: [
         type('INTEGER'),
         type('BIGINT'),
         type('SMALLINT'),
         type('TINYINT'),
         type('HUGEINT'),
         type('UTINYINT'),
         type('USMALLINT'),
         type('UINTEGER'),
         type('UBIGINT'),
         type('UHUGEINT')
      ]
   },
   {
      group: 'float',
      types: [
         type('DECIMAL', { length: true, scale: true }),
         type('FLOAT'),
         type('DOUBLE')
      ]
   },
   {
      group: 'string',
      types: [
         type('VARCHAR'),
         type('JSON'),
         type('UUID')
      ]
   },
   {
      group: 'binary',
      types: [
         type('BLOB'),
         type('BITSTRING')
      ]
   },
   {
      group: 'time',
      types: [
         type('DATE'),
         type('TIME'),
         type('TIMESTAMP'),
         type('TIMESTAMP WITH TIME ZONE'),
         type('TIMESTAMP_S'),
         type('TIMESTAMP_MS'),
         type('TIMESTAMP_NS'),
         type('INTERVAL')
      ]
   },
   {
      group: 'list',
      types: [
         type('VARCHAR[]'),
         type('INTEGER[]'),
         type('BIGINT[]'),
         type('DOUBLE[]')
      ]
   },
   {
      group: 'other',
      types: [
         type('BOOLEAN')
      ]
   }
] as TypesGroup[];
