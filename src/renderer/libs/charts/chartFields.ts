import { QueryResult, TableField } from 'common/interfaces/antares';
import { ChartField } from 'common/interfaces/charts';

const isKeyOf = (field: TableField, name: string, key: string) =>
   key === name || [field.table, field.tableAlias].some(table =>
      key === `${table}.${name}` || (!!table && key === `${table.toLowerCase()}.${name}`));

/**
 * The field of a result row key: drivers key a row by name, alias or `table.name` when names clash. The alias comes first:
 * it can be the name of another column (SELECT a AS b, b AS a)
 */
export function fieldForKey (fields: TableField[], key: string): TableField | undefined {
   return fields.find(field => isKeyOf(field, field.alias, key)) ?? fields.find(field => isKeyOf(field, field.name, key));
}

/** Columns of a result named as the grid headers, typed from the fields */
export function chartFields (result: QueryResult): ChartField[] {
   if (!result.rows.length)
      return result.fields.map(field => ({ name: field.alias || field.name, key: field.alias || field.name, type: field.type }));

   const columns = Object.keys(result.rows[0])
      .filter(key => key !== '_antares_id')
      .map(key => {
         const field = fieldForKey(result.fields, key);
         return { header: field ? field.alias || field.name : key, key, type: field?.type ?? '' };
      });
   const headerCount = new Map<string, number>();
   for (const { header } of columns) headerCount.set(header, (headerCount.get(header) ?? 0) + 1);

   return columns.map(({ header, key, type }) => ({ name: headerCount.get(header) > 1 ? key : header, key, type }));
}

/** Rows keyed by the chart names of `fields`: the driver's rows themselves when the keys already are those */
export function chartRows (result: QueryResult, fields: ChartField[]): Record<string, unknown>[] {
   const rows = result.rows as Record<string, unknown>[];
   if (fields.every(field => field.key === field.name)) return rows;

   return rows.map(row => {
      const named: Record<string, unknown> = {};
      for (const field of fields) named[field.name] = row[field.key];
      return named;
   });
}
