import { TableField } from 'common/interfaces/antares';

/** "Hide all" keeps the primary key columns visible (the first column without one): the grid is never empty */
export const columnsToHideAll = (fields: TableField[]): string[] => {
   const primary = fields.filter(field => field.key === 'pri').map(field => field.name);
   const keep = primary.length ? primary : fields.slice(0, 1).map(field => field.name);
   return fields.map(field => field.name).filter(name => !keep.includes(name));
};

/** "Show only this column": the column and the primary key columns */
export const columnsToShowOnly = (fields: TableField[], name: string): string[] => fields
   .filter(field => field.name !== name && field.key !== 'pri')
   .map(field => field.name);

/**
 * Hidden columns grouped by where they were in the header: `before[name]` are hidden just before the visible
 * column `name`, `after` are hidden after the last visible column
 */
export const hiddenColumnRuns = (fields: TableField[], hidden: Set<string>) => {
   const before: Record<string, string[]> = {};
   let run: string[] = [];

   for (const field of fields) {
      if (hidden.has(field.name))
         run.push(field.name);
      else {
         if (run.length) before[field.name] = run;
         run = [];
      }
   }

   return { before, after: run };
};

/** Copy of the rows without the hidden columns (keys of the rows) */
export const omitColumns = <T extends Record<string, unknown>>(rows: T[], keys: Set<string>): T[] => {
   if (!keys.size) return rows;
   return rows.map(row => {
      const copy = { ...row };
      for (const key of keys) delete copy[key];
      return copy;
   });
};
