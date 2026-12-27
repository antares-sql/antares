import { ConvertedForeign, ConvertedIndex, ConvertedTable } from 'common/interfaces/conversion';

import { SchemaWriter } from '../../core/SchemaWriter';
import { DuckDBDialect } from './DuckDBDialect';

export class DuckDBSchemaWriter extends SchemaWriter {
   protected _ref (name: string) {
      return (this._options.dialect as DuckDBDialect).objectRef(this._options.schema, name);
   }

   /** Numbered by a sequence, created after the rows: it can't be moved forward */
   protected _autoIncrement () {
      return '';
   }

   /** Foreign keys refer only to constraints */
   protected _inlineIndex (table: ConvertedTable, index: ConvertedIndex) {
      const isReferenced = index.type === 'UNIQUE' && this._options.tables.some(({ foreigns }) => foreigns.some(({ refTable, refColumns }) =>
         refTable === table.name && refColumns.length === index.columns.length && refColumns.every(name => index.columns.includes(name))));
      return isReferenced ? `UNIQUE (${this._list(index.columns)})` : null;
   }

   /** Its rows would have to come after the ones they refer to */
   isAddedLater (table: ConvertedTable, { refTable }: ConvertedForeign) {
      return refTable === table.name;
   }

   numbering (table: ConvertedTable, last: string | null, isFree: (name: string) => boolean) {
      const column = table.columns.find(({ autoIncrement }) => autoIncrement);
      if (!column) return [];
      const wanted = `${table.name}_${column.name}_seq`;
      let sequence = wanted;
      for (let i = 2; !isFree(sequence); i++) sequence = `${wanted}_${i}`;

      const start = last === null || BigInt(last) < 1n ? 1n : BigInt(last) + 1n;
      return [
         { sql: `CREATE SEQUENCE ${this._ref(sequence)} START WITH ${start}`, sequence },
         { sql: `ALTER TABLE ${this._ref(table.name)} ALTER COLUMN ${this._id(column.name)} SET DEFAULT nextval(${this._str(this._ref(sequence))})` }
      ];
   }
}
