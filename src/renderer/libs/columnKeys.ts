import { TableField } from 'common/interfaces/antares';

type KeyedField = Pick<TableField, 'schema' | 'key' | 'indexes' | 'foreigns'>;

/** Strongest first. The other types of index (FULLTEXT...) come after these */
const INDEX_TYPES = ['PRIMARY', 'UNIQUE', 'INDEX'];
const KEY_TYPES: Record<string, string> = { pri: 'PRIMARY', uni: 'UNIQUE', mul: 'INDEX', fk: 'FOREIGN' };

const byStrength = (a: string, b: string) => {
   const [first, second] = [a, b].map(type => INDEX_TYPES.includes(type) ? INDEX_TYPES.indexOf(type) : INDEX_TYPES.length);
   return first - second;
};

/** What to draw next to the name of a column: each type of its indexes once, then `FOREIGN` for the foreign keys */
export const columnKeyTypes = ({ key, indexes, foreigns }: KeyedField): string[] => {
   const types = [...new Set((indexes ?? []).map(index => index.type))].sort(byStrength);
   if (foreigns?.length) types.push('FOREIGN');
   // The indexes are not always known: at least the key of the column
   return !types.length && key ? [KEY_TYPES[key]] : types;
};

/** One line for each index and foreign key of a column, for its tooltip */
export const columnKeyLines = ({ schema, indexes, foreigns }: KeyedField): string[] => [
   ...[...indexes ?? []]
      .sort((a, b) => byStrength(a.type, b.type))
      // A part of an index that is an expression has no column
      .map(({ name, type, fields }) => `${type === 'PRIMARY' ? 'PRIMARY KEY' : `${type} ${name}`} (${fields.map(field => field ?? '…').join(', ')})`),
   ...(foreigns ?? []).map(({ constraintName, refSchema, refTable, refField }) => {
      const target = [refSchema !== schema && refSchema, refTable, refField].filter(Boolean).join('.');
      // SQLite has only a number for them
      return ['FOREIGN KEY', typeof constraintName === 'string' && constraintName, '→', target].filter(Boolean).join(' ');
   })
];
