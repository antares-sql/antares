import { TableInfos } from 'common/interfaces/antares';
import { FavoriteTable } from 'common/interfaces/favorites';
import { describe, expect, it } from 'vitest';

import { parseExplorebarSearch } from '@/libs/explorebarSearch';
import { isFavorite, shownFavorites, toggleFavorite } from '@/libs/favoriteTables';

const users: FavoriteTable = { schema: 'app', name: 'users', type: 'table' };
const orders: FavoriteTable = { schema: 'shop', name: 'orders', type: 'view' };
const table = (name: string) => ({ name, type: 'table', rows: 3 }) as unknown as TableInfos;

describe('favorite tables', () => {
   it('adds and removes a table, telling schemas and databases apart', () => {
      const favorites = toggleFavorite(undefined, users);
      expect(favorites).toEqual([users]);
      expect(isFavorite(favorites, { schema: 'other', name: 'users' })).toBe(false);
      expect(isFavorite(favorites, { ...users, database: 'db' })).toBe(false);
      expect(toggleFavorite(favorites, { ...users })).toEqual([]);
   });

   const names = (structure: { name: string; tables: TableInfos[] }[], loaded: string[], term = '', database?: string) =>
      shownFavorites([users, orders, { ...users, name: 'accounts', database: 'db' }], structure, {
         loadedSchemas: new Set(loaded), search: parseExplorebarSearch(term), database
      }).map(({ table }) => table.name);

   it('shows them by name, before their schema is loaded too', () => {
      expect(names([{ name: 'app', tables: [] }, { name: 'shop', tables: [] }], [])).toEqual(['orders', 'users']);
   });

   it('leaves out the tables and the schemas that are gone', () => {
      expect(names([{ name: 'app', tables: [table('other')] }], ['app'])).toEqual([]);
      expect(names([{ name: 'app', tables: [table('users')] }], ['app'])).toEqual(['users']);
   });

   it('follows the search and the open database', () => {
      const structure = [{ name: 'app', tables: [] as TableInfos[] }, { name: 'shop', tables: [] }];
      expect(names(structure, [], 'ord')).toEqual(['orders']);
      expect(names(structure, [], 'app.us')).toEqual(['users']);
      expect(names(structure, [], '', 'db')).toEqual(['accounts']);
   });
});
