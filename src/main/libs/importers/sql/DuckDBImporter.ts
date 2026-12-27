import type { DuckDBConnection } from '@duckdb/node-api';
import * as importer from 'common/interfaces/importer';
import { ScriptObject } from 'common/libs/scriptSchemas';

import { DuckDBClient } from '../../clients/DuckDBClient';
import { ScriptImporter } from './ScriptImporter';

/**
 * Runs an SQL script on a DuckDB database. Statements are not grouped in transactions: an error aborts
 * the whole transaction, so a failed statement would undo the ones before it and fail the ones after.
 */
export default class DuckDBImporter extends ScriptImporter {
   protected readonly _dialect = 'duckdb';
   private readonly _schema?: string;
   private _connection?: DuckDBConnection;

   constructor (private readonly _client: DuckDBClient, options: importer.ImportOptions) {
      super(options);
      this._schema = options.schema;
   }

   protected async open () {
      this._connection = await this._client.getConnection(this._schema);
   }

   protected async execute (sql: string) {
      await this._connection.run(sql);
   }

   protected undoStatements (object: ScriptObject) {
      const { type, name, isTable } = object;
      return type === 'MACRO' ? [`DROP MACRO ${isTable ? 'TABLE ' : ''}IF EXISTS ${name}`] : super.undoStatements(object);
   }

   /** A transaction of the script still open is rolled back */
   protected async close () {
      this._connection?.closeSync();
      this._connection = undefined;
   }
}
