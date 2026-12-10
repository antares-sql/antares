import { AiAgentConfig } from 'common/interfaces/ai';
import { ShortcutRecord } from 'common/shortcuts';
import Store from 'electron-store';
import { defineStore } from 'pinia';

import { AvailableLocale, i18n } from '@/i18n';

const settingsStore = new Store({ name: 'settings' });
const shortcutsStore = new Store({ name: 'shortcuts' });
const isDarkTheme = window.matchMedia('(prefers-color-scheme: dark)');
const defaultAppTheme = isDarkTheme.matches ? 'dark' : 'light';

/** Root font size of the interface: everything sized in rem scales with it (Spectre base is 20px) */
export const uiFontSizes = { small: 18, medium: 20, large: 22, xlarge: 24, xxlarge: 26 } as const;
export type UiFontSize = keyof typeof uiFontSizes;

export type EditorFontSize = 'xsmall' | 'small' | 'medium' | 'large' | 'xlarge' | 'xxlarge';
/** Id of the active theme: a built-in one ('dark', 'light') or an installed one (see stores/themes) */
export type ApplicationTheme = string;

export const useSettingsStore = defineStore('settings', {
   state: () => ({
      locale: settingsStore.get('locale', 'en-US') as AvailableLocale,
      allowPrerelease: settingsStore.get('allow_prerelease', false) as boolean,
      explorebarSize: settingsStore.get('explorebar_size', null) as number,
      /** Split tab groups: share of the width taken by the left group */
      tabGroupsRatio: settingsStore.get('tab_groups_ratio', 0.5) as number,
      notificationsTimeout: settingsStore.get('notifications_timeout', 5) as number,
      dataTabLimit: settingsStore.get('data_tab_limit', 1000) as number,
      /** Rows kept of each result of the query tabs (0 = all): a whole huge result exceeds the memory of the app */
      queryResultsLimit: settingsStore.get('query_results_limit', 100000) as number,
      autoComplete: settingsStore.get('auto_complete', true) as boolean,
      lineWrap: settingsStore.get('line_wrap', true) as boolean,
      executeSelected: settingsStore.get('execute_selected', true) as boolean,
      applicationTheme: settingsStore.get('application_theme', defaultAppTheme) as ApplicationTheme,
      editorFontSize: settingsStore.get('editor_font_size', 'medium') as EditorFontSize,
      uiFontSize: settingsStore.get('ui_font_size', 'medium') as UiFontSize,
      restoreTabs: settingsStore.get('restore_tabs', true) as boolean,
      disableBlur: settingsStore.get('disable_blur', false) as boolean,
      shortcuts: shortcutsStore.get('shortcuts', []) as ShortcutRecord[],
      defaultCopyType: settingsStore.get('default_copy_type', 'cell') as string,
      /** AI agents (opt-in): main reads `ai_enabled` too, at every prompt */
      // On by default: agents and connections still need to be set up before anything is sent
      aiEnabled: settingsStore.get('ai_enabled', true) as boolean,
      aiAgents: settingsStore.get('ai_agents', []) as AiAgentConfig[],
      aiAgentId: settingsStore.get('ai_agent', null) as string | null,
      aiPanelOpen: settingsStore.get('ai_panel_open', false) as boolean,
      aiPanelSize: settingsStore.get('ai_panel_size', 380) as number,
      aiSaveChats: settingsStore.get('ai_save_chats', true) as boolean,
      /** Folder of the last schema export, proposed by the next one */
      exportDirectory: settingsStore.get('export_directory', null) as string | null
   }),
   actions: {
      changeLocale (locale: AvailableLocale) {
         this.locale = locale;
         i18n.global.locale.value = locale;
         settingsStore.set('locale', this.locale);
      },
      changePageSize (limit: number) {
         this.dataTabLimit = limit;
         settingsStore.set('data_tab_limit', this.dataTabLimit);
      },
      changeQueryResultsLimit (limit: number) {
         this.queryResultsLimit = limit;
         settingsStore.set('query_results_limit', this.queryResultsLimit);
      },
      changeAllowPrerelease (allow: boolean) {
         this.allowPrerelease = allow;
         settingsStore.set('allow_prerelease', this.allowPrerelease);
      },
      updateNotificationsTimeout (timeout: number) {
         this.notificationsTimeout = timeout;
         settingsStore.set('notifications_timeout', this.notificationsTimeout);
      },
      changeExportDirectory (dir: string) {
         this.exportDirectory = dir;
         settingsStore.set('export_directory', dir);
      },
      changeExplorebarSize (size: number) {
         this.explorebarSize = size;
         settingsStore.set('explorebar_size', this.explorebarSize);
      },
      changeTabGroupsRatio (ratio: number) {
         this.tabGroupsRatio = ratio;
         settingsStore.set('tab_groups_ratio', this.tabGroupsRatio);
      },
      changeAutoComplete (val: boolean) {
         this.autoComplete = val;
         settingsStore.set('auto_complete', this.autoComplete);
      },
      changeLineWrap (val: boolean) {
         this.lineWrap = val;
         settingsStore.set('line_wrap', this.lineWrap);
      },
      changeExecuteSelected (val: boolean) {
         this.executeSelected = val;
         settingsStore.set('execute_selected', this.executeSelected);
      },
      changeApplicationTheme (theme: string) {
         this.applicationTheme = theme;
         settingsStore.set('application_theme', this.applicationTheme);
      },
      changeUiFontSize (size: UiFontSize) {
         this.uiFontSize = size in uiFontSizes ? size : 'medium';
         settingsStore.set('ui_font_size', this.uiFontSize);
      },
      /** Moves the interface text size one step up (1) or down (-1), or back to the default (0) */
      stepUiFontSize (direction: -1 | 0 | 1) {
         if (direction === 0) return this.changeUiFontSize('medium');
         const sizes = Object.keys(uiFontSizes) as UiFontSize[];
         const index = Math.max(0, sizes.indexOf(this.uiFontSize));
         const next = sizes[Math.min(sizes.length - 1, Math.max(0, index + direction))];
         if (next !== this.uiFontSize) this.changeUiFontSize(next);
      },
      changeEditorFontSize (size: EditorFontSize) {
         this.editorFontSize = size;
         settingsStore.set('editor_font_size', this.editorFontSize);
      },
      changeRestoreTabs (val: boolean) {
         this.restoreTabs = val;
         settingsStore.set('restore_tabs', this.restoreTabs);
      },
      changeAiEnabled (val: boolean) {
         this.aiEnabled = val;
         settingsStore.set('ai_enabled', this.aiEnabled);
      },
      saveAiAgents (agents: AiAgentConfig[]) {
         this.aiAgents = agents;
         settingsStore.set('ai_agents', JSON.parse(JSON.stringify(agents)));
         if (this.aiAgentId && !agents.some(a => a.id === this.aiAgentId)) this.changeAiAgent(null);
      },
      changeAiAgent (id: string | null) {
         this.aiAgentId = id;
         settingsStore.set('ai_agent', id);
      },
      changeAiPanelOpen (val: boolean) {
         this.aiPanelOpen = val;
         settingsStore.set('ai_panel_open', val);
      },
      changeAiSaveChats (val: boolean) {
         this.aiSaveChats = val;
         settingsStore.set('ai_save_chats', val);
      },
      changeAiPanelSize (px: number) {
         this.aiPanelSize = px;
         settingsStore.set('ai_panel_size', px);
      },
      changeDisableBlur (val: boolean) {
         this.disableBlur = val;
         settingsStore.set('disable_blur', this.disableBlur);
      },
      updateShortcuts (shortcuts: ShortcutRecord[]) {
         this.shortcuts = shortcuts;
      },
      changeDefaultCopyType (type: string) {
         this.defaultCopyType = type;
         settingsStore.set('default_copy_type', this.defaultCopyType);
      }
   }
});
