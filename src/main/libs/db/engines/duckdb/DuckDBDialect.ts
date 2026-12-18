import * as antares from 'common/interfaces/antares';

import { QueryDialect } from '../../core/QueryDialect';

export class DuckDBDialect extends QueryDialect {
   /** Name of the connected database (from its file name), set on connect */
   catalog?: string;

   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   /**
    * Reference to an object of the connected database. In `"a"."b"`, "a" can be a database or a schema: when the
    * database is named like one of its schemas (sales.duckdb with a schema "sales") it needs its name too.
    */
   objectRef (schema: string | null | undefined, name: string) {
      const parts = schema ? [schema, name] : [name];
      if (schema && schema.toLowerCase() === this.catalog?.toLowerCase())
         parts.unshift(this.catalog);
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
