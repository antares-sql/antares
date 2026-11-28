import dataTypes from 'common/data-types/sqlserver';

import { DdlGenerator } from '../../core/DdlGenerator';
import { SQLServerDialect } from './SQLServerDialect';

/**
 * Builds T-SQL DDL statements. Pure: returns SQL, never executes it.
 */
export class SQLServerDdl extends DdlGenerator {
   private readonly _dialect = new SQLServerDialect();

   constructor () {
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _ref (schema: string, name: string) {
      return `${this._q(schema)}.${this._q(name)}`;
   }

   createSchema (params: { name: string }): string {
      return `CREATE SCHEMA ${this._q(params.name)}`;
   }

   dropSchema (params: { database: string }): string {
      return `DROP SCHEMA ${this._q(params.database)}`;
   }

   truncateTable (params: { schema: string; table: string }): string {
      return `TRUNCATE TABLE ${this._ref(params.schema, params.table)}`;
   }

   /** TRUNCATE is refused on tables referenced by foreign keys: DELETE works, firing triggers and checking keys */
   deleteAllRows (params: { schema: string; table: string }): string {
      return `DELETE FROM ${this._ref(params.schema, params.table)}`;
   }

   dropTable (params: { schema: string; table: string }): string {
      return `DROP TABLE ${this._ref(params.schema, params.table)}`;
   }

   dropView (params: { schema: string; view: string }): string {
      return `DROP VIEW ${this._ref(params.schema, params.view)}`;
   }

   dropTrigger (params: { schema: string; trigger: string }): string {
      return `DROP TRIGGER ${this._ref(params.schema, params.trigger)}`;
   }

   enableTrigger (params: { schema: string; trigger: string; table: string }): string {
      return `ENABLE TRIGGER ${this._ref(params.schema, params.trigger)} ON ${this._ref(params.schema, params.table)}`;
   }

   disableTrigger (params: { schema: string; trigger: string; table: string }): string {
      return `DISABLE TRIGGER ${this._ref(params.schema, params.trigger)} ON ${this._ref(params.schema, params.table)}`;
   }

   dropRoutine (params: { schema: string; routine: string }): string {
      return `DROP PROCEDURE ${this._ref(params.schema, params.routine)}`;
   }

   dropFunction (params: { schema: string; func: string }): string {
      return `DROP FUNCTION ${this._ref(params.schema, params.func)}`;
   }

   killProcess (id: number): string {
      if (!Number.isInteger(Number(id))) throw new Error(`Invalid session id: ${id}`);
      return `KILL ${Number(id)}`;
   }
}
