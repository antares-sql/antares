import { DOUBLE } from 'common/fieldTypes';
import * as antares from 'common/interfaces/antares';
import { doubleLiteral } from 'common/libs/exactDouble';

/** A clause passed to the builder: raw string/number, array of raw strings or `{ column: 'expression' }` object */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Clause = string | number | string[] | Record<string, any>;

/** A number as every engine reads it, without quotes */
export const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export interface ColumnRef {
   schema: string;
   table: string;
   name: string;
}

/**
 * Renders a QueryBuilderObject to SQL for a specific engine.
 * Pure: no state, no I/O. Engines customize the hooks (quoting, table reference, limit/offset).
 */
export abstract class QueryDialect {
   /** One INSERT writes several rows; false: one statement per row (see `statementBlocks`) */
   readonly multiRowInsert: boolean = true;

   /** An UPDATE or a DELETE can have a limit; false: they change all the rows they find */
   readonly limitsChanges: boolean = true;

   /** The server refuses a text that is not a number in a numeric column; false: it can write 0 in its place */
   protected readonly refusesInvalidNumbers: boolean = true;

   /** Statements of many rows grouped to run in fewer round trips: each alone by default */
   statementBlocks (statements: string[]): string[] {
      return statements;
   }

   /** Quotes a table/schema/column name */
   abstract quoteIdentifier (name: string): string;

   // Literals

   /** SQL string literal (standard SQL: single quotes, quotes doubled) */
   quoteString (value: string): string {
      return `'${value.replaceAll('\'', '\'\'')}'`;
   }

   /** Date/time string literal */
   dateTimeLiteral (value: string): string {
      return this.quoteString(value);
   }

   /** Digits for an approximate column, see `doubleLiteral()` of common/libs/exactDouble.ts */
   doubleLiteral (text: string): string {
      return doubleLiteral(text);
   }

   /** Equality condition on a number read from a row, appended to the column name. Its type is not known */
   numberEquals (value: number | bigint): string {
      const texts = [...new Set([String(value), typeof value === 'number' ? this.doubleLiteral(String(value)) : String(value)])];
      return texts.length > 1 ? `IN (${texts.join(', ')})` : `= ${texts[0]}`;
   }

   /**
    * Value of a numeric column of the given type: never run as SQL when it's not a number. The server knows the other ones it accepts
    * (NaN, Infinity, an amount with its currency)
    */
   numberLiteral (value: string, type?: string): string {
      const text = value.trim();
      if (PLAIN_NUMBER.test(text)) return DOUBLE.includes(type) ? this.doubleLiteral(text) : text;
      if (!text || !this.refusesInvalidNumbers) throw new Error(`Invalid number: ${text || '(empty)'}`);
      return this.numberTextLiteral(value);
   }

   /** What is not a plain number, in a numeric column */
   numberTextLiteral (value: string): string {
      return this.quoteString(value);
   }

   /** Binary literal */
   blobLiteral (data: Buffer): string {
      return `X'${data.toString('hex')}'`;
   }

   /** Bit string literal, e.g. b'0101' */
   bitLiteral (bits: string): string {
      if (!/^[01]*$/.test(bits))
         throw new Error(`Invalid bit value: ${bits}`);
      return `b'${bits}'`;
   }

   /** Vector from its text, e.g. [1,2.5,3] (converted implicitly where the engine allows it) */
   vectorLiteral (text: string): string {
      return this.quoteString(text);
   }

   /** Boolean value as received from the UI ('true' / 'false' / boolean) */
   booleanLiteral (value: string | boolean): string {
      return String(value);
   }

   /** First `length` characters of a text expression */
   leftText (expression: string, length: number): string {
      return `LEFT(${expression}, ${length})`;
   }

   /** Equality condition on a value read as text, appended to the column name */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   textEquals (value: string, _column?: ColumnRef): string {
      return `= ${this.quoteString(value)}`;
   }

   /** Equality condition on a JSON column, appended to the column name: `col${jsonEquals(v)}` */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   jsonEquals (value: unknown, _column?: ColumnRef): string {
      return ` = ${this.quoteString(JSON.stringify(value))}`;
   }

   /** As jsonEquals, for an array: the column can also be of an array type, where the engine has them */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   arrayEquals (value: unknown[], _column: ColumnRef): string {
      return this.jsonEquals(value);
   }

   /** Quotes the keys of object clauses: `where({ id: '= 1' })` → `"id" = 1` */
   protected clauseKey (key: string): string {
      return this.quoteIdentifier(key);
   }

   /** Quotes the column names of INSERT statements */
   protected insertField (field: string): string {
      return this.quoteIdentifier(field);
   }

   protected tableRef (query: antares.QueryBuilderObject): string {
      return `${query.schema ? `${this.quoteIdentifier(query.schema)}.` : ''}${this.quoteIdentifier(query.from)}`;
   }

   /** Post-processes WHERE clauses */
   protected whereClauses (clauses: string[]): string[] {
      return clauses;
   }

   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected limitRaw (query: antares.QueryBuilderObject, _selectArray: string[]): string {
      return query.limit ? `LIMIT ${query.limit} ` : '';
   }

   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected offsetRaw (query: antares.QueryBuilderObject, _selectArray: string[]): string {
      return query.offset ? `OFFSET ${query.offset} ` : '';
   }

   /** Flattens builder arguments into a list of SQL fragments */
   reduce (clauses: Clause[]): string[] {
      return clauses.reduce<string[]>((acc, curr) => {
         switch (typeof curr) {
            case 'number':
            case 'string':
               return [...acc, String(curr)];
            case 'object':
               if (Array.isArray(curr))
                  return [...acc, ...curr];
               else
                  return [...acc, ...Object.entries(curr).map(([key, value]) => `${this.clauseKey(key)} ${value}`)];
         }
         return acc;
      }, []);
   }

   protected fromRaw (query: antares.QueryBuilderObject): string {
      let fromRaw = '';

      if (!query.update.length && !Object.keys(query.insert).length && !!query.from)
         fromRaw = 'FROM';
      else if (Object.keys(query.insert).length)
         fromRaw = 'INTO';

      fromRaw += query.from ? ` ${this.tableRef(query)} ` : '';
      return fromRaw;
   }

   protected insertRaw (query: antares.QueryBuilderObject): string {
      if (!query.insert.length) return '';

      const fieldsList = Object.keys(query.insert[0]).map(field => this.insertField(field));
      const rowsList = query.insert.map(el => `(${Object.values(el).join(', ')})`);

      return `(${fieldsList.join(', ')}) VALUES ${rowsList.join(', ')} `;
   }

   render (query: antares.QueryBuilderObject): string {
      const selectArray = this.reduce(query.select);
      const selectRaw = selectArray.length ? `SELECT ${selectArray.join(', ')} ` : '';

      const fromRaw = this.fromRaw(query);

      const whereArray = this.whereClauses(this.reduce(query.where));
      const whereRaw = whereArray.length ? `WHERE ${whereArray.join(' AND ')} ` : '';

      const updateArray = this.reduce(query.update);
      const updateRaw = updateArray.length ? `SET ${updateArray.join(', ')} ` : '';

      const insertRaw = this.insertRaw(query);

      const groupByArray = this.reduce(query.groupBy);
      const groupByRaw = groupByArray.length ? `GROUP BY ${groupByArray.join(', ')} ` : '';

      const orderByArray = this.reduce(query.orderBy);
      const orderByRaw = orderByArray.length ? `ORDER BY ${orderByArray.join(', ')} ` : '';

      const limitRaw = this.limitRaw(query, selectArray);
      const offsetRaw = this.offsetRaw(query, selectArray);

      return `${selectRaw}${updateRaw ? 'UPDATE' : ''}${insertRaw ? 'INSERT ' : ''}${query.delete ? 'DELETE ' : ''}${fromRaw}${updateRaw}${whereRaw}${groupByRaw}${orderByRaw}${limitRaw}${offsetRaw}${insertRaw}`;
   }
}
