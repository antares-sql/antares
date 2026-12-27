import { ConvertedTable } from 'common/interfaces/conversion';

import { SchemaWriter } from '../../core/SchemaWriter';
import { SQLServerDdl } from './SQLServerDdl';

export class SQLServerSchemaWriter extends SchemaWriter {
   /** Compiling an INSERT of more rows takes far longer than running more of them */
   readonly blockRows = 100;
   private readonly _ddl = new SQLServerDdl();

   protected _autoIncrement () {
      return 'IDENTITY(1,1)';
   }

   comments ({ name, comment, columns }: ConvertedTable) {
      const { schema } = this._options;
      return [
         ...(comment ? [this._ddl.comment(schema, name, null, comment, false)] : []),
         ...columns.filter(column => column.comment).map(column => this._ddl.comment(schema, name, column.name, column.comment, false))
      ];
   }

   /** Values for a numbered column are refused otherwise */
   insert (table: ConvertedTable, rows: string[]) {
      const insert = super.insert(table, rows);
      if (!table.columns.some(({ autoIncrement }) => autoIncrement)) return insert;
      const allow = (state: string) => `SET IDENTITY_INSERT ${this._ref(table.name)} ${state}`;
      return [allow('ON'), insert, allow('OFF')].join(';\n');
   }

   /** With the T they don't depend on the language of the user */
   protected _date (value: string) {
      return this._str(value.replace(' ', 'T'));
   }

   protected _instant (value: string) {
      return this._str(`${value.replace(' ', 'T')}+00:00`);
   }
}
