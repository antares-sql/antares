import { ColumnForeign, ColumnIndex, QueryForeign, TableField, TableIndex } from '../interfaces/antares';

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

/**
 * What a column of a result is in its table: all its indexes and foreign keys, and `key`, the strongest of them.
 * `column` is its name in the table, not the one it has in the result.
 */
export function columnKeys (column: string, rows: Pick<TableIndexRow, 'name' | 'type' | 'column'>[], foreigns: (ColumnForeign & Pick<QueryForeign, 'field'>)[]) {
   const types = rows.filter(row => row.column === column).map(row => row.type);
   const key: TableField['key'] = types.includes('PRIMARY')
      ? 'pri'
      : types.includes('UNIQUE')
         ? 'uni'
         : types.includes('FOREIGN KEY') ? 'fk' : types.length ? 'mul' : undefined;

   return {
      key,
      // The index Firebird has for a foreign key is not one of the user
      indexes: groupTableIndexes(rows.filter(row => row.type !== 'FOREIGN KEY'))
         .filter(index => index.fields.includes(column))
         .map(({ name, type, fields }): ColumnIndex => ({ name, type, fields })),
      foreigns: foreigns
         .filter(foreign => foreign.field === column)
         .map(({ constraintName, refSchema, refTable, refField }): ColumnForeign => ({ constraintName, refSchema, refTable, refField }))
   };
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
