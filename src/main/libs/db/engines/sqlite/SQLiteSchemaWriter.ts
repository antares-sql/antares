import { ConvertedColumn, ConvertedIndex, ConvertedTable, TargetDefault } from 'common/interfaces/conversion';

import { SchemaWriter } from '../../core/SchemaWriter';

export class SQLiteSchemaWriter extends SchemaWriter {
   readonly isAtomic = true;

   /** The foreign keys are checked at the end: it can be told only outside of a transaction */
   session () {
      return ['COMMIT', 'PRAGMA foreign_keys = OFF', 'BEGIN IMMEDIATE'];
   }

   scriptStart () {
      return this._script(['PRAGMA foreign_keys = OFF', 'BEGIN TRANSACTION']);
   }

   scriptEnd () {
      return this._script(['COMMIT']);
   }

   checkForeigns ({ name, foreigns }: ConvertedTable) {
      return foreigns.length ? `PRAGMA ${this._id(this._options.schema)}.foreign_key_check(${this._id(name)})` : null;
   }

   protected _autoIncrement () {
      return 'PRIMARY KEY AUTOINCREMENT';
   }

   protected _column (column: ConvertedColumn) {
      return super._column(column.autoIncrement ? { ...column, type: 'INTEGER' } : column);
   }

   protected _primaryKey (table: ConvertedTable) {
      return table.columns.some(({ autoIncrement }) => autoIncrement) ? '' : `PRIMARY KEY (${this._list(table.primaryKey.columns)})`;
   }

   protected _default (value: TargetDefault) {
      return value.kind === 'expression' && !/^CURRENT_\w+$/i.test(value.value) ? `(${value.value})` : super._default(value);
   }

   /** Always in the same database */
   protected _refParent (table: string) {
      return this._id(table);
   }

   protected _createIndex (table: ConvertedTable, index: ConvertedIndex) {
      return `CREATE ${index.type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._ref(index.name)} ON ${this._id(table.name)} (${this._list(index.columns)})${this._where(index)}`;
   }

   comments (): string[] {
      return [];
   }

   protected _decimal (value: string) {
      return value;
   }
}
