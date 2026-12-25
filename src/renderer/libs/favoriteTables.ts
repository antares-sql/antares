import { TableInfos } from 'common/interfaces/antares';
import { FavoriteTable } from 'common/interfaces/favorites';

import { elementMatches, ExplorebarSearch } from '@/libs/explorebarSearch';

type Target = Pick<FavoriteTable, 'schema' | 'name' | 'database'>;

const isSame = (a: Target, b: Target) => a.schema === b.schema && a.name === b.name && (a.database ?? null) === (b.database ?? null);

export const isFavorite = (favorites: FavoriteTable[] | undefined, target: Target) => (favorites ?? []).some(favorite => isSame(favorite, target));

/** The favorites with the table added, or removed if it was one */
export const toggleFavorite = (favorites: FavoriteTable[] | undefined, table: FavoriteTable): FavoriteTable[] =>
   isFavorite(favorites, table)
      ? favorites.filter(favorite => !isSame(favorite, table))
      : [...(favorites ?? []), table];

export interface ShownFavorite {
   schema: string;
   /** As known by the explorer; only name and type until its schema is loaded */
   table: TableInfos;
}

/**
 * Favorites to show, by name. The ones of schemas and tables that aren't there are left out, not forgotten: they
 * come back with a table created again or a database attached again. A schema not loaded yet can't tell.
 */
export const shownFavorites = (
   favorites: FavoriteTable[] | undefined,
   structure: { name: string; tables: TableInfos[] }[],
   { loadedSchemas, database, search }: { loadedSchemas: Set<string>; database?: string; search: ExplorebarSearch }
): ShownFavorite[] => (favorites ?? [])
   .filter(favorite => (favorite.database ?? null) === (database ?? null))
   .map(({ schema: schemaName, name, type }) => {
      const schema = structure.find(({ name }) => name === schemaName);
      if (!schema) return null;
      const table = schema.tables.find(table => table.name === name);
      if (!table && loadedSchemas.has(schemaName)) return null;
      return { schema: schemaName, table: table ?? { name, type } as TableInfos };
   })
   .filter(favorite => favorite && elementMatches(search, favorite.schema, favorite.table.name))
   .sort((a, b) => a.table.name.localeCompare(b.table.name) || a.schema.localeCompare(b.schema));
