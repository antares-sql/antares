/**
 * Items of the command palette, built from a snapshot of the app state (PaletteContext).
 * Items bound to a connection (tabs, tables, saved queries, tab commands) come only from the selected workspace.
 */
import { Customizations } from 'common/interfaces/customizations';
import { FUNCTION_EVENTS, FunctionEvent, shortcutEvents, ShortcutRecord } from 'common/shortcuts';

import { functionTermKey } from '@/libs/functionTerm';
import { noteTitle } from '@/libs/notes';
import { SETTINGS_TABS } from '@/libs/settingsTabs';
import { iconOfTable, routineName } from '@/libs/tabLabel';
import type { ConnectionNote } from '@/stores/scratchpad';

export type PaletteGroup = 'commands' | 'connections' | 'tabs' | 'tables' | 'queries' | 'settings' | 'scratchpad';

export type ScratchpadTag = 'all' | 'note' | 'todo' | 'query';

export type PaletteAction =
   | { type: 'event'; event: string; isFunction: boolean }
   | { type: 'selectWorkspace'; uid: string }
   | { type: 'selectTab'; uid: string; tab: string }
   | { type: 'openData'; uid: string; schema: string; name: string; elementType: string }
   | { type: 'openQuery'; uid: string; content: string }
   | { type: 'settings'; tab: string }
   | { type: 'scratchpad'; tag: ScratchpadTag };

export interface PaletteItem {
   /** Stable id, key of the usage ranking */
   id: string;
   group: PaletteGroup;
   icon: string;
   label: string;
   detail?: string;
   /** Raw accelerators, formatted by the component */
   keys?: string[];
   /** Text matched besides the label (the SQL of a saved query) */
   searchText?: string;
   action: PaletteAction;
}

export interface PaletteTab {
   uid: string;
   type: string;
   index?: number;
   elementName?: string;
   overload?: string;
   schema?: string;
   content?: string;
   aiTitle?: string;
   filePath?: string;
}

export interface PaletteContext {
   t: (key: string, params?: Record<string, unknown>) => string;
   /** The user's shortcuts */
   shortcuts: ShortcutRecord[];
   platform: NodeJS.Platform;
   connections: { uid: string; name: string; folder?: string }[];
   selected: null | {
      uid: string;
      connected: boolean;
      /** Type of the selected tab, null without tabs */
      selectedTabType: string | null;
      tabs: PaletteTab[];
      /** Some closed tab can be opened again */
      hasClosedTabs: boolean;
      /** Loaded schemas only */
      structure: { name: string; tables: { name: string; type: string }[] }[];
      /** Tools of the workspace tools menu the engine has (customizations) */
      tools: { usersManagement: boolean; processesList: boolean; variables: boolean; attachedDatabases: boolean; extensions: boolean };
      readonly: boolean;
      /** The engine explains queries (customizations) */
      explain?: boolean;
      /** Schema selected in the explorer (breadcrumbs), null when none is */
      schema: string | null;
      /** It's of an attached database: nothing to do on it but reading */
      /** Of an attached database: not exported with the connected one */
      isAttachedSchema: boolean;
      isReadOnlySchema: boolean;
      /** Explorer features the engine has (customizations) */
      explorer: { schemas: boolean; databaseAdd?: boolean; schemaExport: boolean; schemaImport: boolean; schemaCompare: boolean; dataFiles: boolean; dataImport?: boolean };
      /** Element types the engine can create (customizations <element>Add), see CREATABLE_ELEMENTS */
      creatable: string[];
      /** What the engine calls its functions (customizations) */
      functionTerm?: Customizations['functionTerm'];
   };
   notes: ConnectionNote[];
   /** The settings modal hides its update tab */
   updatesDisabled: boolean;
}

/** Events that are not commands of their own */
const HIDDEN_EVENTS = new Set(['open-command-palette', 'open-command-palette-commands']);

type Selected = NonNullable<PaletteContext['selected']>;

/** Temporary tabs (single click in the explorer) handle the same shortcuts as the permanent ones */
const baseTabType = (type: string) => type.replace(/^temp-/, '');

const isQueryTab = (s: Selected) => s.selectedTabType === 'query';
const isDataTab = (s: Selected) => !!s.selectedTabType && baseTabType(s.selectedTabType) === 'data';
/** Tabs that create or edit an element and save it */
const isEditTab = (s: Selected) => !!s.selectedTabType && /^new-|-props$/.test(baseTabType(s.selectedTabType));

/**
 * Commands that act on the selected workspace or tab, shown only where something handles them
 * (the listeners are in Workspace.vue, WorkspaceTabQuery.vue, WorkspaceTabTable.vue, WorkspaceTabSchemaDiagram.vue,
 * WorkspaceTabSchemaDiff.vue
 * and the new/props tabs). Commands not listed here are application commands, always available.
 */
const WORKSPACE_COMMANDS: Record<string, (s: Selected) => boolean> = {
   'open-new-tab': () => true,
   'close-tab': s => !!s.selectedTabType,
   'reopen-closed-tab': s => s.hasClosedTabs,
   'next-tab': s => s.tabs.length > 1,
   'prev-tab': s => s.tabs.length > 1,
   'run-or-reload': s => isQueryTab(s) || isDataTab(s) || ['schema-diagram', 'schema-diff'].includes(s.selectedTabType),
   'run-query-at-cursor': isQueryTab,
   'explain-query': s => isQueryTab(s) && !!s.explain,
   'format-query': isQueryTab,
   'kill-query': isQueryTab,
   'clear-query': isQueryTab,
   'query-history': isQueryTab,
   'open-file': isQueryTab,
   'save-file-as': isQueryTab,
   'save-content': s => isQueryTab(s) || isEditTab(s),
   'open-filter': isDataTab,
   'next-page': isDataTab,
   'prev-page': isDataTab
};

const isCommandAvailable = (event: string, ctx: PaletteContext) => {
   const available = WORKSPACE_COMMANDS[event];
   if (!available) return true;
   return !!ctx.selected?.connected && available(ctx.selected);
};

const COMMAND_ICONS: Record<string, string> = {
   'run-or-reload': 'play',
   'run-query-at-cursor': 'play',
   'explain-query': 'list+search',
   'open-new-tab': 'plus',
   'close-tab': 'x',
   'reopen-closed-tab': 'undo',
   'format-query': 'brush',
   'kill-query': 'power',
   'query-history': 'history',
   'clear-query': 'eraser',
   'open-file': 'folder-open',
   'save-file-as': 'save',
   'save-content': 'save',
   'next-tab': 'arrow-right',
   'prev-tab': 'arrow-left',
   'next-page': 'skip-next',
   'prev-page': 'skip-previous',
   'open-all-connections': 'apps',
   'open-filter': 'search',
   'toggle-console': 'terminal',
   'toggle-ai-panel': 'chat',
   'create-connection': 'plus',
   'open-settings': 'cog',
   'open-scratchpad': 'notebook',
   'open-tasks': 'tasks',
   setFullScreen: 'fit',
   setZoomIn: 'zoom-in',
   setZoomOut: 'zoom-out',
   setZoomReset: 'zoom-in'
};

/**
 * Tools of the workspace tools menu (the console is the toggle-console command): events emitted by the palette only,
 * handled by the selected Workspace.vue
 */
const TOOL_COMMANDS: { event: string; tool: keyof Selected['tools']; i18n: string; icon: string }[] = [
   { event: 'open-users-management', tool: 'usersManagement', i18n: 'database.manageUsers', icon: 'users' },
   { event: 'open-processes-list', tool: 'processesList', i18n: 'database.processesList', icon: 'chip' },
   { event: 'open-variables', tool: 'variables', i18n: 'database.variables', icon: 'shapes' },
   { event: 'open-attached-databases', tool: 'attachedDatabases', i18n: 'database.attachedDatabases', icon: 'link' },
   { event: 'open-extensions', tool: 'extensions', i18n: 'database.extensions', icon: 'puzzle' }
];

/**
 * Actions of the database explorer on the selected connection and on its current schema: events emitted by the palette
 * only, handled by the selected WorkspaceExploreBar.vue
 */
const EXPLORER_COMMANDS: { event: string; i18n: string; icon: string; onSchema?: boolean; available?: (s: Selected) => boolean }[] = [
   { event: 'refresh-structure', i18n: 'commandPalette.refreshStructure', icon: 'refresh' },
   { event: 'disconnect-workspace', i18n: 'connection.disconnect', icon: 'power' },
   { event: 'create-new-schema', i18n: 'database.createNewSchema', icon: 'database+plus', available: s => s.explorer.schemas },
   { event: 'create-new-database', i18n: 'database.createNewDatabase', icon: 'server+plus', available: s => s.explorer.databaseAdd && !s.readonly },
   { event: 'open-data-file', i18n: 'database.openDataFile', icon: 'file-text+arrow', available: s => s.explorer.dataFiles },
   { event: 'create-table-from-file', i18n: 'database.newTableFromFile', icon: 'table+down', onSchema: true, available: s => (s.explorer.dataFiles || s.explorer.dataImport) && !s.readonly },
   { event: 'open-schema-diagram', i18n: 'database.schemaDiagram', icon: 'diagram', onSchema: true },
   { event: 'open-schema-comparison', i18n: 'database.comparison.compareWith', icon: 'compare', onSchema: true, available: s => s.explorer.schemaCompare && !s.isAttachedSchema },
   { event: 'export-schema', i18n: 'database.exportSchema', icon: 'database+up', onSchema: true, available: s => s.explorer.schemaExport && !s.isAttachedSchema },
   { event: 'import-schema', i18n: 'database.importSchema', icon: 'database+down', available: s => s.explorer.schemaImport && !s.readonly }
];

/** Elements created from the explorer schema menu, in its order: type of the new tab, label, icon (the explorer tree glyph with the plus badge: one badge per icon, so trigger functions get the function one, as in the tab bar), customization flag */
export const CREATABLE_ELEMENTS: { element: string; i18n: string; icon: string; flag: string }[] = [
   { element: 'table', i18n: 'database.newTable', icon: 'table+plus', flag: 'tableAdd' },
   { element: 'view', i18n: 'database.newView', icon: 'view+plus', flag: 'viewAdd' },
   { element: 'materialized-view', i18n: 'database.newMaterializedView', icon: 'view+plus', flag: 'materializedViewAdd' },
   { element: 'trigger', i18n: 'database.newTrigger', icon: 'trigger-function+plus', flag: 'triggerAdd' },
   { element: 'routine', i18n: 'database.newRoutine', icon: 'routine+plus', flag: 'routineAdd' },
   { element: 'function', i18n: 'database.newFunction', icon: 'function+plus', flag: 'functionAdd' },
   { element: 'trigger-function', i18n: 'database.newTriggerFunction', icon: 'function+plus', flag: 'triggerFunctionAdd' },
   { element: 'scheduler', i18n: 'database.newScheduler', icon: 'scheduler+plus', flag: 'schedulerAdd' },
   { element: 'user-type', i18n: 'database.newUserType', icon: 'shapes+plus', flag: 'userTypeAdd' },
   { element: 'sequence', i18n: 'database.newSequence', icon: 'number+plus', flag: 'sequenceAdd' }
];

const SCRATCHPAD_TAGS: ScratchpadTag[] = ['all', 'note', 'todo', 'query'];

const firstLine = (text = '') => text.split('\n').map(line => line.trim()).find(Boolean) || '';

/** Same name the tab bar shows */
export const tabLabel = (tab: PaletteTab): string => {
   if (tab.type === 'query') {
      const name = tab.aiTitle || tab.elementName || firstLine(tab.content) || 'Query';
      return tab.filePath || tab.aiTitle ? name : `${name} #${tab.index}`;
   }
   return routineName(tab.elementName, tab.overload) || tab.type;
};

const commandItems = (ctx: PaletteContext): PaletteItem[] => {
   return Object.entries(shortcutEvents)
      .filter(([event]) => !HIDDEN_EVENTS.has(event) && !event.startsWith('select-tab-') && isCommandAvailable(event, ctx))
      .map(([event, def]) => {
         const keys = ctx.shortcuts
            .filter(shortcut => shortcut.event === event && shortcut.os.includes(ctx.platform))
            .flatMap(shortcut => shortcut.keys.map(String));

         return {
            id: `command:${event}`,
            group: 'commands' as const,
            icon: COMMAND_ICONS[event] || 'bolt',
            label: ctx.t(def.i18n, def.i18nParam !== undefined ? { param: def.i18nParam } : undefined),
            keys: keys.length ? keys : undefined,
            action: { type: 'event' as const, event, isFunction: FUNCTION_EVENTS.includes(event as FunctionEvent) }
         };
      });
};

const toolItems = (ctx: PaletteContext): PaletteItem[] => {
   const selected = ctx.selected;
   if (!selected?.connected) return [];

   return TOOL_COMMANDS
      .filter(({ tool }) => selected.tools[tool])
      .map(({ event, i18n, icon }) => ({
         id: `command:${event}`,
         group: 'commands' as const,
         icon,
         label: ctx.t(i18n),
         action: { type: 'event' as const, event, isFunction: false }
      }));
};

const explorerItems = (ctx: PaletteContext): PaletteItem[] => {
   const selected = ctx.selected;
   if (!selected?.connected) return [];

   return EXPLORER_COMMANDS
      .filter(({ onSchema, available }) => (!onSchema || (!!selected.schema && !selected.isReadOnlySchema)) && (!available || available(selected)))
      .map(({ event, i18n, icon, onSchema }) => ({
         id: `command:${event}`,
         group: 'commands' as const,
         icon,
         label: ctx.t(i18n),
         detail: onSchema ? selected.schema : undefined,
         action: { type: 'event' as const, event, isFunction: false }
      }));
};

/** New element tabs in the current schema (events create-element-<type>, handled by WorkspaceExploreBar.vue) */
const createItems = (ctx: PaletteContext): PaletteItem[] => {
   const selected = ctx.selected;
   if (!selected?.connected || !selected.schema || selected.isReadOnlySchema || selected.readonly) return [];

   return CREATABLE_ELEMENTS
      .filter(({ element }) => selected.creatable.includes(element))
      .map(({ element, i18n, icon }) => ({
         id: `command:create-element-${element}`,
         group: 'commands' as const,
         icon,
         label: ctx.t(functionTermKey(i18n, selected)),
         detail: selected.schema,
         action: { type: 'event' as const, event: `create-element-${element}`, isFunction: false }
      }));
};

const connectionItems = (ctx: PaletteContext): PaletteItem[] => [
   ...ctx.connections.map(connection => ({
      id: `connection:${connection.uid}`,
      group: 'connections' as const,
      icon: 'database',
      label: connection.name,
      detail: connection.folder,
      action: { type: 'selectWorkspace' as const, uid: connection.uid }
   })),
   {
      id: 'connection:new',
      group: 'connections',
      icon: 'plus',
      label: ctx.t('connection.createNewConnection'),
      action: { type: 'selectWorkspace', uid: 'NEW' }
   }
];

// The left bar widens over the explorer (handled by TheSettingBar.vue): its tab is shown only on hover
const connectionNamesItem = (ctx: PaletteContext): PaletteItem => ({
   id: 'connection:show-names',
   group: 'commands',
   icon: 'chevron-right',
   label: ctx.t('connection.expandConnections'),
   action: { type: 'event', event: 'show-connection-names', isFunction: false }
});

const tabItems = (ctx: PaletteContext): PaletteItem[] => {
   const selected = ctx.selected;
   if (!selected) return [];

   return selected.tabs.map(tab => ({
      id: `tab:${tab.uid}`,
      group: 'tabs' as const,
      icon: tab.type === 'query' ? 'code' : 'tab',
      label: tabLabel(tab),
      detail: tab.type === 'query' ? undefined : tab.schema,
      action: { type: 'selectTab' as const, uid: selected.uid, tab: tab.uid }
   }));
};

const tableItems = (ctx: PaletteContext): PaletteItem[] => {
   const selected = ctx.selected;
   if (!selected?.connected) return [];

   return selected.structure.flatMap(schema => schema.tables.map(table => ({
      id: `table:${selected.uid}:${schema.name}.${table.name}`,
      group: 'tables' as const,
      icon: iconOfTable(table),
      label: table.name,
      detail: schema.name,
      action: { type: 'openData' as const, uid: selected.uid, schema: schema.name, name: table.name, elementType: table.type }
   })));
};

const queryItems = (ctx: PaletteContext): PaletteItem[] => {
   const selected = ctx.selected;
   if (!selected?.connected) return [];

   return ctx.notes
      .filter(note => note.type === 'query' && !note.isArchived && (note.cUid === selected.uid || note.cUid === null))
      .map(note => ({
         id: `query:${note.uid}`,
         group: 'queries' as const,
         icon: 'file-text',
         label: noteTitle(note),
         detail: firstLine(note.note),
         searchText: note.note,
         action: { type: 'openQuery' as const, uid: selected.uid, content: note.note }
      }));
};

const settingsItems = (ctx: PaletteContext): PaletteItem[] => SETTINGS_TABS
   .filter(({ tab }) => tab !== 'update' || !ctx.updatesDisabled)
   .map(({ tab, i18n, icon }) => ({
      id: `settings:${tab}`,
      group: 'settings' as const,
      icon,
      label: ctx.t(i18n),
      action: { type: 'settings' as const, tab }
   }));

const scratchpadItems = (ctx: PaletteContext): PaletteItem[] => SCRATCHPAD_TAGS.map(tag => ({
   id: `scratchpad:${tag}`,
   group: 'scratchpad' as const,
   icon: 'notebook',
   label: ctx.t(`commandPalette.scratchpad.${tag}`),
   action: { type: 'scratchpad' as const, tag }
}));

export const buildItems = (ctx: PaletteContext): PaletteItem[] => [
   ...commandItems(ctx),
   connectionNamesItem(ctx),
   ...toolItems(ctx),
   ...explorerItems(ctx),
   ...createItems(ctx),
   ...connectionItems(ctx),
   ...tabItems(ctx),
   ...tableItems(ctx),
   ...queryItems(ctx),
   ...settingsItems(ctx),
   ...scratchpadItems(ctx)
];
