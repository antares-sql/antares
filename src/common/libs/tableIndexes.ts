import { TableIndex } from '../interfaces/antares';

/** A row of `getTableIndexes()`: one for each column of the key of an index */
export interface TableIndexRow extends Omit<TableIndex, 'fields' | 'descending'> { column: string; descending?: boolean }

/** The indexes as the table designer has them */
export function groupTableIndexes (rows: TableIndexRow[]): TableIndex[] {
   const indexes = new Map<string, TableIndex>();
   for (const { name, column, type, comment, indexType, indexComment, cardinality, where, include, descending } of rows) {
      if (!indexes.has(name))
         indexes.set(name, { name, fields: [], type, comment, indexType, indexComment, cardinality, where, ...(include ? { include: [...include] } : {}) });

      const index = indexes.get(name);
      index.fields.push(column);
      if (descending) index.descending = [...index.descending ?? [], column];
   }
   return [...indexes.values()];
}

/** The indexes after the change of name of a column. Changes them in place */
export function renameIndexColumn (indexes: TableIndex[], oldName: string, newName: string) {
   for (const index of indexes) {
      for (const columns of [index.fields, index.descending, index.include]) {
         const i = columns?.indexOf(oldName) ?? -1;
         if (i !== -1) columns[i] = newName;
      }
   }
}
