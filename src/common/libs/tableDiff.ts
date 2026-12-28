import { TableField, TableForeign } from 'common/interfaces/antares';

/** Column properties that are part of a column definition and editable from the UI */
const DEFINITION_KEYS: (keyof TableField)[] = [
   'name',
   'type',
   'numLength',
   'numScale',
   'charLength',
   'datePrecision',
   'enumValues',
   'isArray',
   'nullable',
   'unsigned',
   'zerofill',
   'autoIncrement',
   'default',
   'collation',
   'onUpdate',
   'comment',
   'generated',
   'generatedStorage'
];

const BOOLEAN_KEYS: (keyof TableField)[] = ['isArray', 'nullable', 'unsigned', 'zerofill', 'autoIncrement'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const normalize = (key: keyof TableField, value: any) => {
   if (BOOLEAN_KEYS.includes(key)) return !!value;
   if (value === undefined || value === null) return null;
   // For `default` an empty string is meaningful (DEFAULT ''), elsewhere it means "not set"
   if (value === '' && key !== 'default') return null;
   if (typeof value === 'number') return String(value);
   return value;
};

export const isFieldDefinitionChanged = (original: TableField, local: TableField): boolean => {
   return DEFINITION_KEYS.some(key => normalize(key, original[key]) !== normalize(key, local[key]));
};

/**
 * Indexes (in `sequence`) of one longest strictly increasing subsequence.
 * O(n log n) patience sorting.
 */
export const longestIncreasingSubsequence = (sequence: number[]): Set<number> => {
   const tails: number[] = []; // index in sequence of the smallest tail of each length
   const prev: number[] = new Array(sequence.length).fill(-1);

   sequence.forEach((value, i) => {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
         const mid = (lo + hi) >> 1;
         if (sequence[tails[mid]] < value) lo = mid + 1;
         else hi = mid;
      }
      if (lo > 0) prev[i] = tails[lo - 1];
      tails[lo] = i;
   });

   const result = new Set<number>();
   let k = tails.length ? tails[tails.length - 1] : -1;
   while (k !== -1) {
      result.add(k);
      k = prev[k];
   }
   return result;
};

export type FieldWithPosition = TableField & {
   /** Column name to place this column after, `false` for FIRST, `undefined` to keep its position */
   after?: string | false;
};

/** `orgGenerated`/`orgGeneratedStorage`: engines that can not alter a generation rebuild the column */
export type FieldChange = FieldWithPosition & { orgName: string };

/**
 * Compares the original and the edited columns of a table, matched by `_antares_id`.
 *
 * - `additions`: new columns, always with a position.
 * - `changes`: only columns whose definition changed or that must be moved. A position (`after`)
 *   is set only for moved columns: the columns that keep their relative order are the longest
 *   increasing subsequence of the original positions, so a reorder moves the fewest columns.
 * - `deletions`: removed columns.
 *
 * Additions and changes are returned in the final column order: emitted in this order
 * in a single ALTER statement, every `AFTER` refers to a column already in its final place.
 */
export const diffTableFields = (originalFields: TableField[], localFields: TableField[]) => {
   const originalById = new Map(originalFields.map((field, i) => [field._antares_id, { field, index: i }]));
   const localIds = new Set(localFields.map(field => field._antares_id));

   const survivors = localFields.filter(field => originalById.has(field._antares_id));
   const stable = longestIncreasingSubsequence(survivors.map(field => originalById.get(field._antares_id).index));
   const stableIds = new Set(survivors.filter((_, i) => stable.has(i)).map(field => field._antares_id));

   const additions: FieldWithPosition[] = [];
   const changes: FieldChange[] = [];

   localFields.forEach((field, i) => {
      const after: string | false = i > 0 ? localFields[i - 1].name : false;
      const original = originalById.get(field._antares_id);

      if (!original) {
         additions.push({ ...field, after });
         return;
      }

      const moved = !stableIds.has(field._antares_id);
      if (!moved && !isFieldDefinitionChanged(original.field, field)) return;

      const change: FieldChange = {
         ...field,
         orgName: original.field.name,
         orgGenerated: original.field.generated,
         orgGeneratedStorage: original.field.generatedStorage
      };
      if (moved) change.after = after;
      else delete change.after;
      changes.push(change);
   });

   const deletions = originalFields.filter(field => !localIds.has(field._antares_id));

   return { additions, changes, deletions };
};

/** What belongs to a whole foreign key, not to one of its columns */
const FOREIGN_KEYS = ['constraintName', 'refSchema', 'refTable', 'onUpdate', 'onDelete'] as const;

/**
 * Compares the original and the edited foreign keys of a table: one row for each column, matched by `_antares_id`.
 *
 * A key can only be dropped and created again, so one that changes is in `changes` with all of its rows, also if only
 * one of them was edited. What belongs to the whole key is taken from the row where it was edited.
 * A new row with the name of an existing key is one more column of it.
 *
 * `foreigns`: the edited rows, with the same values of the changes.
 */
export const diffTableForeigns = (originalForeigns: TableForeign[], localForeigns: TableForeign[]) => {
   const originalById = new Map(originalForeigns.map(foreign => [foreign._antares_id, foreign]));
   const originalNames = new Set(originalForeigns.map(({ constraintName }) => constraintName));
   /** Original name of the key of a row, `undefined` for a new key */
   const ownerOf = (foreign: TableForeign) => originalById.get(foreign._antares_id)?.constraintName ??
      (originalNames.has(foreign.constraintName) ? foreign.constraintName : undefined);

   const edited = new Map<TableForeign, TableForeign>();
   const changes: TableForeign[] = [];
   const deletions: TableForeign[] = [];

   for (const name of originalNames) {
      const originals = originalForeigns.filter(({ constraintName }) => constraintName === name);
      const rows = localForeigns.filter(foreign => ownerOf(foreign) === name);

      if (!rows.length) {
         deletions.push(...originals);
         continue;
      }

      const isChanged = rows.length !== originals.length ||
         rows.some(row => JSON.stringify(row) !== JSON.stringify(originalById.get(row._antares_id)));
      if (!isChanged) continue;

      const kept = rows.filter(row => originalById.has(row._antares_id));
      const sources = kept.length ? kept : rows;
      const common = Object.fromEntries(FOREIGN_KEYS.map(key =>
         [key, (sources.find(row => row[key] !== originals[0][key]) ?? sources[0])[key]]));

      rows.forEach(row => {
         const change = { ...row, ...common };
         edited.set(row, change);
         changes.push({ ...change, oldName: name });
      });
   }

   return {
      foreigns: localForeigns.map(foreign => edited.get(foreign) ?? foreign),
      additions: localForeigns.filter(foreign => ownerOf(foreign) === undefined),
      changes,
      deletions
   };
};
