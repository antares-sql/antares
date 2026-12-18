import * as antares from 'common/interfaces/antares';

import { QueryDialect } from '../../core/QueryDialect';

/** A schema where DuckDB knows it: every attached database is a catalog */
export interface SchemaRef { catalog: string; schema: string }

export class DuckDBDialect extends QueryDialect {
   /** Name of the connected database (from its file name), set on connect */
   catalog?: string;
   /** Schemas of the attached databases, by their name in the app (see DuckDBAttached) */
   attachedSchemas = new Map<string, SchemaRef>();

   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   schemaRef (schema: string): SchemaRef {
      return this.attachedSchemas.get(schema) ?? { catalog: this.catalog ?? '', schema };
   }

   private _isCatalog (name: string) {
      return [this.catalog, ...[...this.attachedSchemas.values()].map(ref => ref.catalog)]
         .some(catalog => catalog?.toLowerCase() === name.toLowerCase());
   }

   /**
    * Reference to an object. In `"a"."b"`, "a" can be a database or a schema: when a schema is named like a database
    * (sales.duckdb with a schema "sales") the name of its database is needed too, as for the attached ones.
    */
   objectRef (schema: string | null | undefined, name: string) {
      const parts = schema ? [schema, name] : [name];
      if (schema && (this.attachedSchemas.has(schema) || this._isCatalog(schema))) {
         const ref = this.schemaRef(schema);
         parts.splice(0, 1, ref.catalog, ref.schema);
      }
      return parts.map(part => this.quoteIdentifier(part)).join('.');
   }

   protected tableRef (query: antares.QueryBuilderObject) {
      return this.objectRef(query.schema, query.from);
   }

   protected whereClauses (clauses: string[]) {
      return clauses.map(clause => clause.replace(/= null$/i, 'IS NULL'));
   }

   /**
    * UPDATE and DELETE have no LIMIT, and tables without a primary key are common in DuckDB: the rows to change are
    * picked by rowid, so editing one of two identical rows does not change both.
    */
   render (query: antares.QueryBuilderObject): string {
      const isChange = query.delete || query.update.length > 0;
      if (!isChange) return super.render(query);

      const { limit, where } = query;
      if (!limit || !where.length)
         return super.render({ ...query, limit: null, offset: null });

      const conditions = this.whereClauses(this.reduce(where)).join(' AND ');
      return super.render({
         ...query,
         limit: null,
         offset: null,
         where: [`rowid IN (SELECT rowid FROM ${this.tableRef(query)} WHERE ${conditions} LIMIT ${limit})`]
      });
   }
}
