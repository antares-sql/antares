/**
 * Items of the command palette, built from a snapshot of the app state (PaletteContext).
 * Items bound to a connection (tabs, tables, saved queries, tab commands) come only from the selected workspace.
 */
import { FUNCTION_EVENTS, FunctionEvent, shortcutEvents, ShortcutRecord } from 'common/shortcuts';

import { noteTitle } from '@/libs/notes';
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
   schema?: string;
   content?: string;
   aiTitle?: string;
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
      /** Loaded schemas only */
      structure: { name: string; tables: { name: string; type: string }[] }[];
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
 * (the listeners are in Workspace.vue, WorkspaceTabQuery.vue, WorkspaceTabTable.vue, WorkspaceTabSchemaDiagram.vue
 * and the new/props tabs). Commands not listed here are application commands, always available.
 */
const WORKSPACE_COMMANDS: Record<string, (s: Selected) => boolean> = {
   'open-new-tab': () => true,
   'close-tab': s => !!s.selectedTabType,
   'next-tab': s => s.tabs.length > 1,
   'prev-tab': s => s.tabs.length > 1,
   'run-or-reload': s => isQueryTab(s) || isDataTab(s) || s.selectedTabType === 'schema-diagram',
   'run-query-at-cursor': isQueryTab,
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
   'open-new-tab': 'plus',
   'close-tab': 'x',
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
   setFullScreen: 'fit',
   setZoomIn: 'zoom-in',
   setZoomOut: 'zoom-out',
   setZoomReset: 'zoom-in'
};

const SETTINGS_TABS: { tab: string; i18n: string; icon: string }[] = [
   { tab: 'general', i18n: 'application.general', icon: 'cog' },
   { tab: 'themes', i18n: 'application.themes', icon: 'palette' },
   { tab: 'shortcuts', i18n: 'application.shortcuts', icon: 'keyboard' },
   { tab: 'ai', i18n: 'ai.agents', icon: 'robot' },
   { tab: 'data', i18n: 'application.data', icon: 'database' },
   { tab: 'update', i18n: 'application.update', icon: 'download' },
   { tab: 'changelog', i18n: 'application.changelog', icon: 'list-bullets' },
   { tab: 'about', i18n: 'application.about', icon: 'info' }
];

const SCRATCHPAD_TAGS: ScratchpadTag[] = ['all', 'note', 'todo', 'query'];

const firstLine = (text = '') => text.split('\n').map(line => line.trim()).find(Boolean) || '';

/** Same name the tab bar shows */
export const tabLabel = (tab: PaletteTab): string => {
   if (tab.type === 'query')
      return `${tab.aiTitle || tab.elementName || firstLine(tab.content) || 'Query'} #${tab.index}`;
   return tab.elementName || tab.type;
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
      icon: table.type === 'view' ? 'view' : 'table',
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
   ...connectionItems(ctx),
   ...tabItems(ctx),
   ...tableItems(ctx),
   ...queryItems(ctx),
   ...settingsItems(ctx),
   ...scratchpadItems(ctx)
];
