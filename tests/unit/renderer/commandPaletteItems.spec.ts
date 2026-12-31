import { describe, expect, it } from 'vitest';

import { buildItems, PaletteContext, PaletteItem } from '@/libs/commandPalette/items';
import type { ConnectionNote } from '@/stores/scratchpad';

const note = (fields: Partial<ConnectionNote>): ConnectionNote => ({
   uid: 'N:1',
   cUid: null,
   isArchived: false,
   type: 'query',
   note: 'SELECT 1',
   date: new Date(),
   ...fields
});

const ctx = (fields: Partial<PaletteContext> = {}): PaletteContext => ({
   t: (key: string) => key,
   shortcuts: [
      { event: 'run-or-reload', keys: ['F5'], os: ['linux', 'win32', 'darwin'] },
      { event: 'open-settings', keys: ['CommandOrControl+,'], os: ['darwin'] }
   ],
   platform: 'linux',
   connections: [
      { uid: 'c1', name: 'Docker PostgreSQL', folder: 'Docker' },
      { uid: 'c2', name: 'Local SQLite' }
   ],
   selected: {
      uid: 'c1',
      connected: true,
      selectedTabType: 'query',
      tabs: [{ uid: 't1', type: 'query', index: 1, content: 'SELECT *\nFROM actor' }],
      hasClosedTabs: false,
      structure: [{ name: 'public', tables: [{ name: 'actor', type: 'table' }, { name: 'actor_info', type: 'view' }] }],
      tools: { usersManagement: true, processesList: true, variables: false, attachedDatabases: false, extensions: false },
      readonly: false,
      schema: 'public',
      isAttachedSchema: false,
      isReadOnlySchema: false,
      explorer: { schemas: true, databaseAdd: true, schemaExport: true, schemaImport: true, schemaCompare: true, dataFiles: true },
      creatable: ['table', 'view', 'trigger-function']
   },
   notes: [],
   updatesDisabled: false,
   ...fields
});

const byId = (items: PaletteItem[], id: string) => items.find(item => item.id === id);

describe('command palette items', () => {
   const commandsWith = (fields: Partial<PaletteContext['selected']>, selected = true) => buildItems(ctx({
      selected: selected ? { ...ctx().selected, ...fields } : null
   })).filter(item => item.group === 'commands').map(item => item.id.replace('command:', ''));

   it('query commands only with a query tab selected', () => {
      const query = commandsWith({ selectedTabType: 'query' });
      expect(query).toEqual(expect.arrayContaining(['run-or-reload', 'run-query-at-cursor', 'format-query', 'kill-query', 'clear-query', 'query-history', 'open-file', 'save-file-as', 'save-content']));
      expect(query).not.toContain('open-filter');
      expect(query).not.toContain('next-page');

      const data = commandsWith({ selectedTabType: 'data' });
      expect(data).not.toContain('format-query');
      expect(data).not.toContain('run-query-at-cursor');
      expect(data).not.toContain('save-content');
   });

   it('data commands only with a data tab selected, temporary ones included', () => {
      for (const type of ['data', 'temp-data']) {
         const data = commandsWith({ selectedTabType: type });
         expect(data).toEqual(expect.arrayContaining(['run-or-reload', 'open-filter', 'next-page', 'prev-page']));
      }
      expect(commandsWith({ selectedTabType: 'schema-diagram' })).toContain('run-or-reload');
      expect(commandsWith({ selectedTabType: 'schema-diagram' })).not.toContain('open-filter');
      expect(commandsWith({ selectedTabType: 'schema-diff' })).toContain('run-or-reload');
   });

   it('save content on the tabs that edit an element', () => {
      expect(commandsWith({ selectedTabType: 'table-props' })).toContain('save-content');
      expect(commandsWith({ selectedTabType: 'temp-routine-props' })).toContain('save-content');
      expect(commandsWith({ selectedTabType: 'new-view' })).toContain('save-content');
   });

   it('tools only when connected and available on the engine', () => {
      const connected = commandsWith({});
      expect(connected).toEqual(expect.arrayContaining(['open-users-management', 'open-processes-list']));
      expect(connected).not.toContain('open-variables');

      const disconnected = commandsWith({ connected: false });
      expect(disconnected).not.toContain('open-users-management');
      expect(disconnected).not.toContain('open-processes-list');
      expect(commandsWith({}, false)).not.toContain('open-users-management');
   });

   it('explorer actions on the connection and on the current schema', () => {
      const all = commandsWith({});
      expect(all).toEqual(expect.arrayContaining(['refresh-structure', 'disconnect-workspace', 'create-new-schema', 'open-data-file', 'open-schema-diagram', 'open-schema-comparison', 'export-schema', 'import-schema']));

      const noSchema = commandsWith({ schema: null });
      expect(noSchema).toEqual(expect.arrayContaining(['refresh-structure', 'disconnect-workspace', 'create-new-schema']));
      expect(noSchema).not.toContain('open-schema-diagram');
      expect(noSchema).not.toContain('open-schema-comparison');
      expect(noSchema).not.toContain('create-table-from-file');
      expect(noSchema).not.toContain('export-schema');
      // Its dialog asks for the schema
      expect(noSchema).toContain('import-schema');

      expect(all).toContain('create-table-from-file');
      expect(all).toContain('create-new-database');
      expect(commandsWith({ readonly: true })).not.toContain('create-new-database');
      expect(commandsWith({ readonly: true })).not.toContain('import-schema');
      expect(commandsWith({ readonly: true })).not.toContain('create-table-from-file');
      const limited = commandsWith({ explorer: { schemas: false, schemaExport: false, schemaImport: false, schemaCompare: false, dataFiles: false } });
      expect(limited).not.toContain('open-schema-comparison');
      expect(limited).not.toContain('create-new-schema');
      expect(limited).not.toContain('create-new-database');
      expect(limited).not.toContain('open-data-file');
      expect(limited).not.toContain('export-schema');
      expect(limited).not.toContain('import-schema');
      expect(commandsWith({ connected: false })).not.toContain('refresh-structure');

      const attached = commandsWith({ isAttachedSchema: true, isReadOnlySchema: true });
      expect(attached).toContain('refresh-structure');
      for (const command of ['open-schema-diagram', 'export-schema', 'create-table-from-file', 'create-element-table'])
         expect(attached).not.toContain(command);

      const editable = commandsWith({ isAttachedSchema: true });
      for (const command of ['open-schema-diagram', 'create-element-table'])
         expect(editable).toContain(command);
      expect(editable).not.toContain('export-schema');
      expect(editable).toContain('import-schema');

      const diagram = buildItems(ctx()).find(item => item.id === 'command:open-schema-diagram');
      expect(diagram.detail).toBe('public');
   });

   it('new elements in the current schema, only those the engine can create', () => {
      const all = commandsWith({});
      expect(all).toEqual(expect.arrayContaining(['create-element-table', 'create-element-view', 'create-element-trigger-function']));
      expect(all).not.toContain('create-element-scheduler');
      expect(buildItems(ctx()).find(item => item.id === 'command:create-element-table').detail).toBe('public');

      expect(commandsWith({ schema: null })).not.toContain('create-element-table');
      expect(commandsWith({ readonly: true })).not.toContain('create-element-table');
      expect(commandsWith({ connected: false })).not.toContain('create-element-table');
   });

   it('tab bar commands follow the open tabs', () => {
      const oneTab = commandsWith({ selectedTabType: 'query' });
      expect(oneTab).toEqual(expect.arrayContaining(['open-new-tab', 'close-tab']));
      expect(oneTab).not.toContain('next-tab');

      const twoTabs = commandsWith({ tabs: [...ctx().selected.tabs, { uid: 't2', type: 'data', elementName: 'actor' }] });
      expect(twoTabs).toEqual(expect.arrayContaining(['next-tab', 'prev-tab']));

      expect(oneTab).not.toContain('reopen-closed-tab');
      expect(commandsWith({ selectedTabType: null, tabs: [], hasClosedTabs: true })).toContain('reopen-closed-tab');

      const noTab = commandsWith({ selectedTabType: null, tabs: [] });
      expect(noTab).toContain('open-new-tab');
      expect(noTab).not.toContain('close-tab');
      expect(noTab).not.toContain('run-or-reload');
      expect(noTab).not.toContain('open-filter');
   });

   it('without a connected workspace only the application commands remain', () => {
      for (const commands of [commandsWith({ connected: false }), commandsWith({}, false)]) {
         expect(commands).toContain('open-settings');
         expect(commands).not.toContain('open-new-tab');
         expect(commands).not.toContain('run-or-reload');
         expect(commands).not.toContain('next-page');
      }
   });

   it('palette and tab number events are not commands', () => {
      const items = buildItems(ctx());
      expect(byId(items, 'command:open-command-palette')).toBeUndefined();
      expect(byId(items, 'command:select-tab-1')).toBeUndefined();
   });

   it('command items carry the user keys for the platform', () => {
      const items = buildItems(ctx());
      expect(byId(items, 'command:run-or-reload').keys).toEqual(['F5']);
      expect(byId(items, 'command:open-settings').keys).toBeUndefined(); // bound only on darwin
      expect(byId(items, 'command:run-or-reload').action).toEqual({ type: 'event', event: 'run-or-reload', isFunction: false });
      expect(byId(items, 'command:setFullScreen').action).toEqual({ type: 'event', event: 'setFullScreen', isFunction: true });
   });

   it('connections are always listed, with their folder, plus a new connection item', () => {
      const items = buildItems(ctx({ selected: null }));
      expect(byId(items, 'connection:c1')).toMatchObject({ label: 'Docker PostgreSQL', detail: 'Docker', action: { type: 'selectWorkspace', uid: 'c1' } });
      expect(byId(items, 'connection:new').action).toEqual({ type: 'selectWorkspace', uid: 'NEW' });
   });

   it('an item widens the left bar to show the full connection names', () => {
      const items = buildItems(ctx({ selected: null }));
      expect(byId(items, 'connection:show-names')).toMatchObject({
         group: 'commands', // also in the commands mode (">")
         label: 'connection.expandConnections',
         action: { type: 'event', event: 'show-connection-names', isFunction: false }
      });
   });

   it('tabs come from the selected workspace', () => {
      const items = buildItems(ctx());
      expect(byId(items, 'tab:t1')).toMatchObject({ label: 'SELECT * #1', action: { type: 'selectTab', uid: 'c1', tab: 't1' } });
   });

   it('file tabs show the file name without the tab number', () => {
      const items = buildItems(ctx({
         selected: { ...ctx().selected, tabs: [{ uid: 't2', type: 'query', index: 2, elementName: 'report.sql', filePath: '/tmp/report.sql' }] }
      }));
      expect(byId(items, 'tab:t2')).toMatchObject({ label: 'report.sql' });
   });

   it('tabs named by the AI agent show their title without the tab number', () => {
      const items = buildItems(ctx({
         selected: { ...ctx().selected, tabs: [{ uid: 't3', type: 'query', index: 3, aiTitle: 'Top films', content: 'SELECT 1' }] }
      }));
      expect(byId(items, 'tab:t3')).toMatchObject({ label: 'Top films' });
   });

   it('tables come only from the selected workspace loaded structure', () => {
      const items = buildItems(ctx());
      expect(byId(items, 'table:c1:public.actor')).toMatchObject({
         label: 'actor',
         detail: 'public',
         action: { type: 'openData', uid: 'c1', schema: 'public', name: 'actor', elementType: 'table' }
      });
      expect(byId(items, 'table:c1:public.actor_info').action).toMatchObject({ elementType: 'view' });

      const disconnected = buildItems(ctx({ selected: { ...ctx().selected, connected: false } }));
      expect(disconnected.some(item => item.group === 'tables')).toBe(false);
   });

   it('saved queries: selected connection or global, not archived, only when connected', () => {
      const notes = [
         note({ uid: 'N:own', cUid: 'c1', title: 'Top actors' }),
         note({ uid: 'N:global', cUid: null, title: 'Global' }),
         note({ uid: 'N:other', cUid: 'c2', title: 'Other' }),
         note({ uid: 'N:archived', cUid: 'c1', title: 'Old', isArchived: true }),
         note({ uid: 'N:note', cUid: 'c1', type: 'note', title: 'A note' })
      ];
      const items = buildItems(ctx({ notes }));
      expect(items.filter(item => item.group === 'queries').map(item => item.id)).toEqual(['query:N:own', 'query:N:global']);
      expect(byId(items, 'query:N:own').action).toEqual({ type: 'openQuery', uid: 'c1', content: 'SELECT 1' });

      const disconnected = buildItems(ctx({ notes, selected: { ...ctx().selected, connected: false } }));
      expect(disconnected.some(item => item.group === 'queries')).toBe(false);
   });

   it('saved query label falls back to the first SQL line and SQL is searchable', () => {
      const items = buildItems(ctx({ notes: [note({ uid: 'N:1', title: 'QUERY: N:1', note: '\nSELECT 1\nFROM dual' })] }));
      expect(byId(items, 'query:N:1')).toMatchObject({ label: 'SELECT 1', searchText: '\nSELECT 1\nFROM dual' });
   });

   it('notes and todos are never items, the four scratchpad views are', () => {
      const items = buildItems(ctx({ notes: [note({ type: 'note', cUid: 'c1' }), note({ uid: 'N:2', type: 'todo' })] }));
      expect(items.filter(item => item.group === 'scratchpad').map(item => item.action))
         .toEqual(['all', 'note', 'todo', 'query'].map(tag => ({ type: 'scratchpad', tag })));
      expect(items.some(item => item.id.startsWith('query:'))).toBe(false);
   });

   it('settings sections match the tabs of the settings modal', () => {
      // The AI tab is where AI is turned back on: always listed, like in the modal
      expect(byId(buildItems(ctx({ updatesDisabled: false })), 'settings:ai')).toBeDefined();
      expect(byId(buildItems(ctx()), 'settings:update')).toBeDefined();
      // The modal hides the update tab when updates are disabled
      expect(byId(buildItems(ctx({ updatesDisabled: true })), 'settings:update')).toBeUndefined();
      expect(byId(buildItems(ctx()), 'settings:shortcuts').action).toEqual({ type: 'settings', tab: 'shortcuts' });
   });
});
