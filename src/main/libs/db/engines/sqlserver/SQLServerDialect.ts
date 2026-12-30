import * as antares from 'common/interfaces/antares';
import { literalsOf } from 'common/libs/sqlLiterals';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

/** SQL Server accepts at most 1000 rows in a single INSERT ... VALUES */
const MAX_INSERT_ROWS = 1000;

/**
 * T-SQL rendering: bracket-quoted identifiers, Unicode string literals, 0x binary literals,
 * TOP (n) instead of LIMIT and OFFSET ... FETCH for pages (which requires an ORDER BY).
 */
export class SQLServerDialect extends QueryDialect {
   readonly literals = literalsOf('mssql');
   protected readonly refusesInvalidNumbers = false; // A sign alone is 0

   quoteIdentifier (name: string) {
      return `[${name.replaceAll(']', ']]')}]`;
   }

   /** Types without =, or that are never equal to a text */
   typedEquals (value: string | number | bigint | Buffer, { name, type }: ColumnRef) {
      const column = this.quoteIdentifier(name);
      if (typeof value === 'number' && type === 'SQL_VARIANT') // A FLOAT there is not equal to a DECIMAL
         return `IS NOT NULL AND TRY_CONVERT(FLOAT, ${column}) ${this.numberEquals(value)}`;
      if (Buffer.isBuffer(value) && type === 'IMAGE') return `IS NOT NULL AND CONVERT(VARBINARY(MAX), ${column}) = ${this.literals.blob(value)}`;
      if (typeof value !== 'string') return null;
      const text = this.quoteString(value);
      switch (type) {
         case 'GEOMETRY':
         case 'GEOGRAPHY':
            return `IS NOT NULL AND CAST(${column} AS VARBINARY(MAX)) = CAST(${this.literals.spatial(value, type)} AS VARBINARY(MAX))`;
         case 'SQL_VARIANT': // 121: the dates as they are read
            return `IS NOT NULL AND ${text} IN (CONVERT(NVARCHAR(4000), ${column}), TRY_CONVERT(NVARCHAR(4000), ${column}, 121))`;
         case 'TEXT':
         case 'NTEXT':
         case 'XML':
            return `IS NOT NULL AND CONVERT(NVARCHAR(MAX), ${column}) = ${text}`;
      }
      return null;
   }

   protected whereClauses (clauses: string[]) {
      return clauses.map(clause => clause.replace(/= null$/i, 'IS NULL'));
   }

   render (query: antares.QueryBuilderObject): string {
      if (query.insert.length)
         return this.renderInsert(query);

      const whereArray = this.whereClauses(this.reduce(query.where));
      const whereRaw = whereArray.length ? ` WHERE ${whereArray.join(' AND ')}` : '';
      const topRaw = query.limit ? ` TOP (${query.limit})` : '';

      if (query.delete)
         return `DELETE${topRaw} FROM ${this.tableRef(query)}${whereRaw}`;

      const updateArray = this.reduce(query.update);
      if (updateArray.length)
         return `UPDATE${topRaw} ${this.tableRef(query)} SET ${updateArray.join(', ')}${whereRaw}`;

      const selectArray = this.reduce(query.select);
      const fromRaw = query.from ? ` FROM ${this.tableRef(query)}` : '';
      const groupByArray = this.reduce(query.groupBy);
      const groupByRaw = groupByArray.length ? ` GROUP BY ${groupByArray.join(', ')}` : '';
      const orderByArray = this.reduce(query.orderBy);
      const columns = selectArray.length ? selectArray.join(', ') : '*';

      // A page after the first one needs OFFSET ... FETCH, which needs an ORDER BY: any order is fine
      if (query.offset) {
         const orderByRaw = ` ORDER BY ${orderByArray.length ? orderByArray.join(', ') : '(SELECT NULL)'}`;
         const fetchRaw = query.limit ? ` FETCH NEXT ${query.limit} ROWS ONLY` : '';
         return `SELECT ${columns}${fromRaw}${whereRaw}${groupByRaw}${orderByRaw} OFFSET ${query.offset} ROWS${fetchRaw}`;
      }

      const orderByRaw = orderByArray.length ? ` ORDER BY ${orderByArray.join(', ')}` : '';
      return `SELECT${topRaw} ${columns}${fromRaw}${whereRaw}${groupByRaw}${orderByRaw}`;
   }

   /**
    * Values for an IDENTITY column are refused unless IDENTITY_INSERT is ON for the table:
    * it's switched on (and off again) only when one of the inserted columns is the identity one.
    */
   private renderInsert (query: antares.QueryBuilderObject): string {
      const columns = Object.keys(query.insert[0]);
      const fields = columns.map(field => this.insertField(field)).join(', ');
      const table = this.tableRef(query);
      const statements: string[] = [];

      for (let i = 0; i < query.insert.length; i += MAX_INSERT_ROWS) {
         const rows = query.insert.slice(i, i + MAX_INSERT_ROWS).map(row => `(${Object.values(row).join(', ')})`);
         statements.push(`INSERT INTO ${table} (${fields}) VALUES ${rows.join(', ')}`);
      }

      const hasIdentity = `EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID(${this.quoteString(table)}) AND name IN (${columns.map(c => this.quoteString(c)).join(', ')}))`;
      return [
         `IF ${hasIdentity} SET IDENTITY_INSERT ${table} ON`,
         ...statements,
         `IF ${hasIdentity} SET IDENTITY_INSERT ${table} OFF`
      ].join(';\n');
   }
}
