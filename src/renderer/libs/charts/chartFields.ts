import { QueryResult, TableField } from 'common/interfaces/antares';
import { ChartField } from 'common/interfaces/charts';

/** The field of a result row key: drivers key a row by name, alias or `table.name` when names clash */
export function fieldForKey (fields: TableField[], key: string): TableField | undefined {
   return fields.find(field => {
      let names = [
         field.name,
         field.alias,
         `${field.table}.${field.name}`,
         `${field.table}.${field.alias}`,
         `${field.tableAlias}.${field.name}`,
         `${field.tableAlias}.${field.alias}`
      ];

      if (field.table)
         names = [...names, `${field.table.toLowerCase()}.${field.name}`, `${field.table.toLowerCase()}.${field.alias}`];

      if (field.tableAlias)
         names = [...names, `${field.tableAlias.toLowerCase()}.${field.name}`, `${field.tableAlias.toLowerCase()}.${field.alias}`];

      return names.includes(key);
   });
}

/** Columns of a result as the grid shows them: the row keys, typed from the fields */
export function chartFields (result: QueryResult): ChartField[] {
   if (!result.rows.length)
      return result.fields.map(field => ({ name: field.alias || field.name, type: field.type }));

   return Object.keys(result.rows[0])
      .filter(key => key !== '_antares_id')
      .map(key => ({ name: key, type: fieldForKey(result.fields, key)?.type ?? '' }));
}
