import { TableFromImportParams } from 'common/interfaces/tableApis';
import { importTableField } from 'common/libs/importTypes';

import { DatabaseClient } from '../db/core/contracts';
import { FileImportOptions, importFile } from './fileImport';

/**
 * Creates a table with the columns chosen for a file, then writes its rows as an import into an existing table.
 * The table is dropped if the rows can't all be written (error or cancellation): nothing half done is left behind.
 * Resolves to the rows written.
 */
export async function createTableFromImport (client: DatabaseClient, params: TableFromImportParams, options: FileImportOptions): Promise<number> {
   const { uid, schema, table, columns, file, tableOptions, locale } = params;

   await client.createTable({
      schema,
      fields: columns.map(column => importTableField(schema, table, column)),
      foreigns: [],
      indexes: [],
      checks: [],
      options: { ...tableOptions, name: table, type: 'table' }
   });

   try {
      return await importFile(client, {
         uid,
         schema,
         table,
         file,
         locale,
         fields: Object.fromEntries(columns.map(column => [column.name, column.type])),
         row: Object.fromEntries(columns.map(column => [column.name, {
            group: 'file',
            method: '',
            params: { column: column.fileColumn },
            value: null as unknown,
            length: column.length
         }]))
      }, options);
   }
   catch (err) {
      await client.dropTable({ schema, table }).catch((): null => null);
      throw err;
   }
}
