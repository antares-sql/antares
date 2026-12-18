import { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';

import { afterDotSource, SqlCompletionProvider, SqlEntity } from '@/libs/editor/sql/completion';

// The editor key bindings read the settings store (electron-store): not needed here
vi.mock('@/libs/editor/keymap', () => ({ yieldingToAppShortcuts: (bindings: unknown) => bindings }));

const columns: Record<string, string[]> = {
   'antares.film': ['film_id', 'title'],
   'pagila.film': ['film_id', 'title', 'rating'],
   'pagila.actor': ['actor_id', 'first_name']
};

const schemas: Record<string, SqlEntity[]> = {
   pagila: [
      { name: 'actor', type: 'table' },
      { name: 'film', type: 'table' },
      { name: 'film_list', type: 'view' },
      { name: 'last_day()', type: 'function' }
   ],
   film: [{ name: 'not_a_table', type: 'table' }], // a schema named as a table of the current one
   remote: [{ name: 'public', type: 'schema' }], // an attached database, and one of its schemas
   'remote.public': [{ name: 'people', type: 'table' }]
};

const provider: SqlCompletionProvider = {
   getEntities: () => [],
   getQueryColumns: async () => [],
   getTableColumns: async (table, schema = 'antares') => columns[`${schema}.${table}`] ?? null,
   getSchemaElements: async schema => schemas[schema] ?? null
};

/** Completions at `|` */
const complete = async (sql: string) => {
   const pos = sql.indexOf('|');
   const state = EditorState.create({ doc: sql.replace('|', '') });
   const result = await afterDotSource(provider)(new CompletionContext(state, pos, false)) as CompletionResult;
   return result ? { from: result.from, labels: result.options.map(option => `${option.label}:${option.type}`) } : null;
};

describe('afterDotSource', () => {
   it('offers the schemas of an attached database, then their tables', async () => {
      expect((await complete('SELECT * FROM remote.|')).labels).toEqual(['public:schema']);
      expect((await complete('SELECT * FROM remote.public.pe|')).labels).toEqual(['people:table']);
   });

   it('offers the tables, views and routines of a schema after its name', async () => {
      expect(await complete('SELECT * FROM pagila.fi|')).toEqual({
         from: 21,
         labels: ['actor:table', 'film:table', 'film_list:view', 'last_day():function']
      });
   });

   it('offers the columns of a table of another schema after schema.table', async () => {
      expect((await complete('SELECT pagila.film.| FROM pagila.film'))?.labels).toEqual(['film_id:column', 'title:column', 'rating:column']);
   });

   it('prefers the columns of a table of the current schema to a schema with the same name', async () => {
      expect((await complete('SELECT film.| FROM film'))?.labels).toEqual(['film_id:column', 'title:column']);
   });

   it('resolves aliases of tables of other schemas', async () => {
      expect((await complete('SELECT a.| FROM pagila.actor a'))?.labels).toEqual(['actor_id:column', 'first_name:column']);
   });

   it('offers the columns of a subquery, with those its * brings in', async () => {
      expect((await complete('SELECT s.| FROM (SELECT 1 AS n, a.* FROM pagila.actor a) s'))?.labels)
         .toEqual(['n:column', 'actor_id:column', 'first_name:column']);
   });

   it('offers the columns of a CTE', async () => {
      expect((await complete('WITH r AS (SELECT title, 1 AS n FROM film) SELECT r.| FROM r'))?.labels).toEqual(['title:column', 'n:column']);
   });

   it('offers nothing after a name that is neither a table, an alias nor a schema', async () => {
      expect(await complete('SELECT x.| FROM film')).toBeNull();
   });
});
