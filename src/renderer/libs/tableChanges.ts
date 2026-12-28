import { TableField, TableForeign, TableIndex } from 'common/interfaces/antares';
import { diffTableFields, isFieldDefinitionChanged } from 'common/libs/tableDiff';

export interface TableStructure {
   fields: TableField[];
   indexes: TableIndex[];
   foreigns: TableForeign[];
}

/** Unsaved changes of a row of the table structure */
export interface FieldMarks {
   isAdded?: boolean;
   /** Changed cells, by the name of their column in the grid */
   cells: Set<string>;
   /** Names of the saved fields removed right above the row, or below it for the ones after the last row */
   removedAbove?: string[];
   removedBelow?: string[];
}

/** Properties of a field shown by each column of the grid */
const CELLS: Record<string, (keyof TableField)[]> = {
   name: ['name'],
   type: ['type'],
   array: ['isArray'],
   length: ['numLength', 'numScale', 'charLength', 'datePrecision', 'enumValues'],
   unsigned: ['unsigned'],
   nullable: ['nullable'],
   zerofill: ['zerofill'],
   default: ['default', 'autoIncrement', 'onUpdate', 'generated', 'generatedStorage'],
   comment: ['comment'],
   collation: ['collation']
};

/** The keys a field is in, as shown by its icons. Not by name: a renamed field keeps its keys */
const keysOf = (field: TableField, { indexes, foreigns }: TableStructure) => JSON.stringify([
   indexes.filter(index => index.fields.includes(field.name)).map(index => [index._antares_id, index.type]),
   foreigns.filter(foreign => foreign.field === field.name).map(({ _antares_id: id, refTable, refField }) => [id, refTable, refField])
]);

/** What saving would change in the fields of a table, by `_antares_id`: only the fields with something to mark */
export const fieldMarks = (saved: TableStructure, local: TableStructure): Map<string, FieldMarks> => {
   const marks = new Map<string, FieldMarks>();
   const marksOf = (id: string) => {
      if (!marks.has(id)) marks.set(id, { cells: new Set() });
      return marks.get(id);
   };

   // The same differences the save is made of
   const { additions, changes, deletions } = diffTableFields(saved.fields, local.fields);
   const savedById = new Map(saved.fields.map(field => [field._antares_id, field]));

   for (const { _antares_id: id } of additions) marksOf(id).isAdded = true;
   for (const change of changes) {
      const { cells } = marksOf(change._antares_id);
      const original = savedById.get(change._antares_id);
      if (change.after !== undefined) cells.add('order');
      for (const [cell, keys] of Object.entries(CELLS)) {
         // Compared one property at a time, as the save compares all of them
         const only = (field: TableField) => Object.fromEntries(keys.map(key => [key, field[key]])) as unknown as TableField;
         if (isFieldDefinitionChanged(only(original), only(change))) cells.add(cell);
      }
   }

   for (const field of local.fields) {
      const original = savedById.get(field._antares_id);
      if (original && keysOf(original, saved) !== keysOf(field, local)) marksOf(field._antares_id).cells.add('keys');
   }

   const removed = new Set(deletions.map(field => field._antares_id));
   saved.fields.forEach((field, i) => {
      if (!removed.has(field._antares_id)) return;
      const isKept = ({ _antares_id: id }: TableField) => !removed.has(id);
      const next = saved.fields.slice(i + 1).find(isKept);
      const previous = saved.fields.slice(0, i).reverse().find(isKept);
      if (next) (marksOf(next._antares_id).removedAbove ??= []).push(field.name);
      else if (previous) (marksOf(previous._antares_id).removedBelow ??= []).push(field.name);
   });

   return marks;
};
