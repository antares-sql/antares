import * as importer from 'common/interfaces/importer';
import { ScriptObject } from 'common/libs/scriptSchemas';
import sql = require('mssql');

import { SQLServerClient } from '../../clients/SQLServerClient';
import { SQLServerDdl } from '../../db/engines/sqlserver/SQLServerDdl';
import { ScriptImporter } from './ScriptImporter';

/** sqlcmd commands (:setvar, :r, :on error...): not T-SQL, the server would refuse them */
const SQLCMD_COMMAND = /^\s*:[A-Za-z]/;

/**
 * Runs a T-SQL script batch by batch (split on GO), on one connection: IDENTITY_INSERT, USE,
 * SET options and #temp tables of a batch stay for the next ones, as in sqlcmd and SSMS.
 */
export default class SQLServerImporter extends ScriptImporter {
   protected readonly _dialect = 'mssql';
   private readonly _client: SQLServerClient;
   private _pool?: sql.ConnectionPool;

   constructor (client: SQLServerClient, options: importer.ImportOptions) {
      super(options);
      this._client = client;
   }

   protected async open () {
      this._pool = await this._client.getConnection();
   }

   /** Lines with sqlcmd commands are left out of the batch */
   protected prepareStatement (batch: string) {
      if (!batch.split(/\r?\n/).some(line => SQLCMD_COMMAND.test(line))) return batch;
      return batch.split(/\r?\n/).filter(line => !SQLCMD_COMMAND.test(line)).join('\n').trim();
   }

   protected async execute (batch: string) {
      await this._pool.request().batch(batch);
   }

   protected undoStatements (object: ScriptObject) {
      return object.type === 'TABLE' ? [new SQLServerDdl().dropReferencedTable(object.name)] : super.undoStatements(object);
   }

   protected async close () {
      const pool = this._pool;
      this._pool = undefined;
      await pool?.close().catch((): null => null);
   }
}
