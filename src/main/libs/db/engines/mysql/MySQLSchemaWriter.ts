import { ConvertedColumn, ConvertedIndex, ConvertedTable } from 'common/interfaces/conversion';

import { SchemaWriter } from '../../core/SchemaWriter';

export class MySQLSchemaWriter extends SchemaWriter {
   /** A value that doesn't fit is an error, a 0 is not the next number, and the times are in UTC as the ones read */
   session () {
      return [
         'SET SESSION sql_mode = \'NO_AUTO_VALUE_ON_ZERO,STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO\'',
         'SET SESSION time_zone = \'+00:00\''
      ];
   }

   protected _autoIncrement () {
      return 'AUTO_INCREMENT';
   }

   protected _inlineComment ({ comment }: ConvertedColumn) {
      return comment ? `COMMENT ${this._str(comment)}` : '';
   }

   protected _boolean (value: boolean) {
      return value ? '1' : '0';
   }

   protected _default (value: Parameters<SchemaWriter['_default']>[0]) {
      return value.kind === 'boolean' ? this._boolean(value.value) : super._default(value);
   }

   /** The numbered column must be the first one of a key from the beginning */
   protected _inlineIndex ({ columns, primaryKey }: ConvertedTable, index: ConvertedIndex) {
      const numbered = columns.find(({ autoIncrement }) => autoIncrement)?.name;
      return numbered && index.columns[0] === numbered && primaryKey?.columns[0] !== numbered
         ? `${index.type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._id(index.name)} (${this._list(index.columns)})`
         : null;
   }

   protected _tableOptions ({ comment }: ConvertedTable) {
      const { collation } = this._options;
      return ` ENGINE=InnoDB DEFAULT CHARSET=utf8mb4${collation ? ` COLLATE=${collation}` : ''}${comment ? ` COMMENT=${this._str(comment)}` : ''}`;
   }

   /** Written with the table */
   comments (): string[] {
      return [];
   }

   dropForeign (table: string, name: string) {
      return `ALTER TABLE ${this._ref(table)} DROP FOREIGN KEY ${this._id(name)}`;
   }
}
