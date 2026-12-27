import { ColumnFacts, ModelColumn, ModelSchema, SchemaFacts } from 'common/interfaces/conversion';

/** Columns joined by foreign keys: they must have the same type, as in some engines a key wants the one it refers to */
export interface ColumnGroup {
   members: { table: string; column: ModelColumn }[];
   /** What all of them need */
   column: ModelColumn;
   facts: ColumnFacts;
}

const columnKey = (table: string, column: string) => JSON.stringify([table, column]);

const highest = (values: (number | null | undefined)[]) => {
   const known = values.filter(value => typeof value === 'number');
   return known.length ? Math.max(...known) : undefined;
};
const all = <T>(values: T[]) => values.every(Boolean);

function mergeFacts (facts: ColumnFacts[]): ColumnFacts {
   const sum = (key: 'outside' | 'invalid' | 'mixed') => facts.some(item => item[key] !== undefined)
      ? { [key]: facts.reduce((total, item) => total + (item[key] ?? 0), 0) }
      : {};
   const max = (key: 'scale' | 'length') => facts.some(item => item[key] !== undefined) ? { [key]: highest(facts.map(item => item[key])) ?? null } : {};
   // Only the number of digits matters
   const numbers = facts.map(item => item.maxAbs).filter(Boolean).sort((a, b) => Number(b) - Number(a));
   return {
      ...sum('outside'),
      ...sum('invalid'),
      ...sum('mixed'),
      ...max('scale'),
      ...max('length'),
      ...(facts.some(item => item.maxAbs !== undefined) ? { maxAbs: numbers[0] ?? null } : {})
   };
}

function mergeColumns (columns: ModelColumn[]): ModelColumn {
   const [first] = columns;
   const limited = (key: 'length' | 'precision') => all(columns.map(column => column[key])) ? highest(columns.map(column => column[key])) : undefined;
   const bytes = highest(columns.map(column => (column.bytes ?? 0) * (column.unsigned && columns.some(other => !other.unsigned) ? 2 : 1)));
   return {
      ...first,
      ...(bytes ? { bytes, unsigned: all(columns.map(column => column.unsigned)) } : {}),
      length: limited('length'),
      precision: limited('precision'),
      scale: highest(columns.map(column => column.scale)),
      isFixed: all(columns.map(column => column.isFixed)),
      isSingle: all(columns.map(column => column.isSingle)),
      fraction: highest(columns.map(column => column.fraction)),
      values: columns.some(column => column.values) ? [...new Set(columns.flatMap(column => column.values ?? []))] : undefined
   };
}

/** 0 and 1 of MySQL are integers in the group of an integer */
const asInteger = (column: ModelColumn): ModelColumn => column.kind === 'boolean' && column.bytes ? { ...column, kind: 'integer' } : column;

/** Each column of the schema with its group, alone if no foreign key joins it. By table and column */
export function columnGroups (schema: ModelSchema, facts: SchemaFacts): (table: string, column: string) => ColumnGroup {
   const parents = new Map<string, string>();
   const columns = new Map<string, ColumnGroup['members'][number]>();
   for (const table of schema.tables) {
      for (const column of table.columns) {
         const key = columnKey(table.name, column.name);
         columns.set(key, { table: table.name, column });
         parents.set(key, key);
      }
   }
   const root = (key: string): string => parents.get(key) === key ? key : root(parents.get(key));

   for (const table of schema.tables) {
      for (const { columns: own, refTable, refColumns, refSchema } of table.foreigns) {
         if (refSchema !== schema.name) continue;
         own.forEach((column, i) => {
            const [a, b] = [columnKey(table.name, column), columnKey(refTable, refColumns[i])];
            if (!columns.has(a) || !columns.has(b)) return;
            if (asInteger(columns.get(a).column).kind === asInteger(columns.get(b).column).kind) parents.set(root(a), root(b));
         });
      }
   }

   const groups = new Map<string, ColumnGroup>();
   for (const [key, member] of columns) {
      const id = root(key);
      if (!groups.has(id)) groups.set(id, { members: [], column: null, facts: null });
      groups.get(id).members.push(member);
   }
   for (const group of groups.values()) {
      const isMixed = new Set(group.members.map(({ column }) => column.kind)).size > 1;
      group.column = mergeColumns(group.members.map(({ column }) => isMixed ? asInteger(column) : column));
      group.facts = mergeFacts(group.members.map(({ table, column }) => facts[table]?.[column.name] ?? {}));
   }
   return (table, column) => groups.get(root(columnKey(table, column)));
}
