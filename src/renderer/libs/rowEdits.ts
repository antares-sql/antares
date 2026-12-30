import { BLOB } from 'common/fieldTypes';
import { TableField } from 'common/interfaces/antares';
import { RowChanges } from 'common/interfaces/tableApis';
import { dateTimePattern, formatDateTime, isValidDateTime } from 'common/libs/dates';

import { formatCellValue } from '@/libs/cellText';

/** A cell of the grid changed and not saved yet */
export interface CellEdit {
   type: string;
   /** New value; for a binary column the path of the file to read */
   content: unknown;
   original: unknown;
}

/** Changed cells of a row, by key of the result rows */
export type RowEdits = Record<string, CellEdit>;

type Row = Record<string, unknown>;

/** The value typed is the one the cell had: nothing to save */
export const isSameValue = (original: unknown, content: unknown, type: string, precision?: number | false) => {
   if (original === null || original === undefined || content === null || content === undefined)
      return (original ?? null) === (content ?? null);
   if (BLOB.includes(type)) return false; // The path of a file
   return String(formatCellValue(original as string, type, precision)) === String(content);
};

/** The edits of a row after a cell changed: back to its original value, the cell has none */
export const withCellEdit = (edits: RowEdits, key: string, edit: CellEdit, precision?: number | false): RowEdits => {
   const { [key]: previous, ...others } = edits;
   const original = previous ? previous.original : edit.original;
   return isSameValue(original, edit.content, edit.type, precision) ? others : { ...edits, [key]: { ...edit, original } };
};

/** The row as it was read from the database */
export const originalRow = (row: Row, edits: RowEdits): Row => {
   const original = { ...row };
   for (const key in edits) original[key] = edits[key].original;
   return original;
};

/** Name in the table: the one in the result can be an alias, also equal to another column */
export const columnName = (field: TableField) => field.orgName || field.name;

/** Whether the rows are of one table, that can be changed */
export const areRowsEditable = (fieldsByKey: Record<string, TableField>, elementType?: string) => {
   const fields = Object.values(fieldsByKey ?? {});
   const { schema, table } = fields[0] ?? {};
   return elementType !== 'view' && !!schema && !!table && fields.every(field => field?.schema === schema && field.table === table);
};

/** What the main process needs to find a row and save it */
export const toRowChanges = (row: Row, edits: RowEdits, fieldsByKey: Record<string, TableField>): RowChanges => {
   const original = originalRow(row, edits);
   delete original._antares_id;
   for (const key in original) {
      const value = original[key];
      if (value instanceof Date && isValidDateTime(value))
         original[key] = formatDateTime(value, dateTimePattern(fieldsByKey[key]?.datePrecision));
   }

   const column = (key: string) => fieldsByKey[key] ? columnName(fieldsByKey[key]) : key;
   return {
      orgRow: Object.fromEntries(Object.entries(original).map(([key, value]) => [column(key), value])),
      cells: Object.entries(edits).map(([key, { type, content }]) => ({ field: column(key), type, content }))
   };
};
