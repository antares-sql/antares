import { BLOB } from 'common/fieldTypes';
import { TableField } from 'common/interfaces/antares';
import { RowChanges } from 'common/interfaces/tableApis';
import { dateTimePattern, formatDateTime, isValidDateTime } from 'common/libs/dates';

import { formatCellValue } from '@/libs/cellText';

/** A cell of the grid changed and not saved yet */
export interface CellEdit {
   /** Column of the table */
   field: string;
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

/** What the main process needs to save a row. `idOf`: value of its key, null without a single-column one */
export const toRowChanges = (row: Row, edits: RowEdits, fieldsByKey: Record<string, TableField>, idOf: (row: Row) => unknown): RowChanges => {
   const original = originalRow(row, edits);
   delete original._antares_id;
   for (const key in original) {
      const value = original[key];
      if (value instanceof Date && isValidDateTime(value))
         original[key] = formatDateTime(value, dateTimePattern(fieldsByKey[key]?.datePrecision));
   }

   return {
      id: idOf(original) ?? null,
      orgRow: Object.fromEntries(Object.entries(original).map(([key, value]) => [fieldsByKey[key]?.name ?? key, value])),
      cells: Object.values(edits).map(({ field, type, content }) => ({ field, type, content }))
   };
};
