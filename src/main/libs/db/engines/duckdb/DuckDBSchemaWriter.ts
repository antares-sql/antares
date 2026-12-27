import { ConvertedForeign, ConvertedIndex, ConvertedTable } from 'common/interfaces/conversion';

import { SchemaWriter } from '../../core/SchemaWriter';
import { DuckDBDialect } from './DuckDBDialect';

export class DuckDBSchemaWriter extends SchemaWriter {
   protected _ref (name: string) {
      return (this._options.dialect as DuckDBDialect).objectRef(this._options.isScript ? undefined : this._options.schema, name);
   }

   scriptStart (createsSchema: boolean) {
      const schema = this._id(this._options.schema);
      return createsSchema ? this._script([`CREATE SCHEMA IF NOT EXISTS ${schema}`, `USE ${schema}`]) : '';
   }

   /** A referenced table can't be dropped, nor a sequence before the table it numbers */
   scriptDrop (tables: ConvertedTable[]) {
      const names = new Set(this._options.tables.map(({ name }) => name.toLowerCase()));
      const sequences = tables.map(table => this._sequenceName(table, name => !names.has(name.toLowerCase()))).filter(Boolean);
      return super.scriptDrop([...tables].reverse()) + this._script(sequences.map(name => `DROP SEQUENCE IF EXISTS ${this._ref(name)}`));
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

   /** Its rows would have to come after the ones they refer to, as they do in a file: there nothing can be changed later */
   isAddedLater (table: ConvertedTable, { refTable }: ConvertedForeign) {
      return !this._options.isScript && refTable === table.name;
   }

   private _sequenceName (table: ConvertedTable, isFree: (name: string) => boolean) {
      const column = table.columns.find(({ autoIncrement }) => autoIncrement);
      if (!column) return null;
      const wanted = `${table.name}_${column.name}_seq`;
      let sequence = wanted;
      for (let i = 2; !isFree(sequence); i++) sequence = `${wanted}_${i}`;
      return sequence;
   }

   numbering (table: ConvertedTable, last: string | null, isFree: (name: string) => boolean) {
      const column = table.columns.find(({ autoIncrement }) => autoIncrement);
      if (!column) return [];
      const sequence = this._sequenceName(table, isFree);

      const start = last === null || BigInt(last) < 1n ? 1n : BigInt(last) + 1n;
      return [
         { sql: `CREATE SEQUENCE ${this._ref(sequence)} START WITH ${start}`, sequence },
         { sql: `ALTER TABLE ${this._ref(table.name)} ALTER COLUMN ${this._id(column.name)} SET DEFAULT nextval(${this._str(this._ref(sequence))})` }
      ];
   }
}
