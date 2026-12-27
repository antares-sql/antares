import { TableField } from 'common/interfaces/antares';

import Tables from '@/ipc-api/Tables';

/** The database gives the column the next number when it's left out of an INSERT: also serial columns and defaults from a sequence */
export const isAutoIncrement = (column: Pick<TableField, 'autoIncrement' | 'isIdentity' | 'default'>) =>
   !!column.autoIncrement || !!column.isIdentity || /\bnextval\s*\(/i.test(column.default ?? '');

type InsertColumn = Pick<TableField, 'autoIncrement' | 'isIdentity' | 'default' | 'generated' | 'isSystemValue'>;

const isGenerated = (column: Pick<TableField, 'generated' | 'isSystemValue'>) => !!column.generated || !!column.isSystemValue;

/** Positions of the generated columns: an INSERT with a value for them fails. None when there would be no column left */
export const generatedColumns = (columns: Pick<TableField, 'generated' | 'isSystemValue'>[]) => {
   const positions = columns.flatMap((column, i) => isGenerated(column) ? [i] : []);
   return positions.length < columns.length ? positions : [];
};

/** Positions of the auto increment columns, none when there would be no column left (the generated ones are never inserted) */
export const omittableColumns = (columns: InsertColumn[]) => {
   const positions = columns.flatMap((column, i) => isAutoIncrement(column) ? [i] : []);
   return columns.some(column => !isAutoIncrement(column) && !isGenerated(column)) ? positions : [];
};

/** Columns of a table, none when they can't be read */
export const readColumns = async (uid: string, { schema, table }: { schema: string; table: string }): Promise<TableField[]> => {
   const params = { uid, schema, table };
   const { status, response } = await Tables.getTableColumns(params);
   return status === 'success' ? response as TableField[] : [];
};

/**
 * Positions of the auto increment columns of a result. The columns of its tables are read again: not every engine
 * gives the fields of a result all the details of the columns
 */
export const autoIncrementColumns = async (uid: string, fields: TableField[], read = readColumns): Promise<number[]> => {
   const tables = new Map<string, { schema: string; table: string }>();
   const keyOf = ({ schema, table }: { schema: string; table?: string }) => JSON.stringify([schema, table]);
   for (const field of fields)
      if (field.schema && field.table) tables.set(keyOf(field), { schema: field.schema, table: field.table });

   const columns = new Map<string, TableField[]>();
   for (const [key, table] of tables) columns.set(key, await read(uid, table));

   return omittableColumns(fields.map(field =>
      columns.get(keyOf(field))?.find(column => column.name === (field.orgName || field.name)) ?? {}));
};
