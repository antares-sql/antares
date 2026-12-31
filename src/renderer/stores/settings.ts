import { AiAgentConfig } from 'common/interfaces/ai';
import { DEFAULT_CSV_OPTIONS, ExportRowsArgs, isCsvOptions } from 'common/libs/exportRows';
import { ShortcutRecord } from 'common/shortcuts';
import Store from 'electron-store';
import { defineStore } from 'pinia';

import { AvailableLocale, i18n } from '@/i18n';
import { importableSettings, PortableSetting } from '@/libs/dataBackup';
import { Indentation, isIndentation } from '@/libs/editor/indentation';
import { isKeywordCase, KeywordCase } from '@/libs/editor/sql/formatSql';
import { FontMode, isFontMode } from '@/libs/fonts';
import { FontSize, fontSizeScales, isFontSize } from '@/libs/fontSizes';
import { isReduceMotion, ReduceMotion } from '@/libs/reducedMotion';

export { editorFontSizes, uiFontSizes } from '@/libs/fontSizes';

const settingsStore = new Store({ name: 'settings' });
const shortcutsStore = new Store({ name: 'shortcuts' });
const isDarkTheme = window.matchMedia('(prefers-color-scheme: dark)');
const defaultAppTheme = isDarkTheme.matches ? 'dark' : 'light';

export type UiFontSize = FontSize;
export type EditorFontSize = FontSize;

const storedUiFontSize = settingsStore.get('ui_font_size', 'medium') as string;
const storedEditorFontSize = settingsStore.get('editor_font_size', 'medium') as string;
const storedKeywordCase = settingsStore.get('format_keyword_case', 'upper') as string;
const storedIndentation = settingsStore.get('editor_indentation', '4') as string;
const storedReduceMotion = settingsStore.get('reduce_motion', 'system') as string;
const storedUiFont = settingsStore.get('ui_font', 'default') as string;
const storedEditorFont = settingsStore.get('editor_font', 'default') as string;
const storedNumberAlignment = settingsStore.get('number_alignment', 'right') as string;

export type NumberAlignment = 'left' | 'right';
const isNumberAlignment = (val: string): val is NumberAlignment => val === 'left' || val === 'right';

const storedCsvOptions = settingsStore.get('csv_options', null);
const storedQueryToolbarPosition = settingsStore.get('query_toolbar_position', 'top') as string;

export type QueryToolbarPosition = 'top' | 'bottom';
const isQueryToolbarPosition = (val: string): val is QueryToolbarPosition => val === 'top' || val === 'bottom';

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
      /** Error notifications stay until the user closes them, the others still close after the timeout */
      keepErrorNotifications: settingsStore.get('keep_error_notifications', false) as boolean,
      dataTabLimit: settingsStore.get('data_tab_limit', 1000) as number,
      /** Values of the data grids colored by their data type (strings, numbers, dates...) */
      dataTypeColors: settingsStore.get('data_type_colors', true) as boolean,
      /** Changed cells wait to be saved together, after a review; off: each one is saved as soon as it's left */
      confirmRowEdits: settingsStore.get('confirm_row_edits', true) as boolean,
      /** Results grids show the number of each row in a first column */
      showRowNumbers: settingsStore.get('show_row_numbers', false) as boolean,
      /** Results grids show the type of each column under its name */
      showColumnTypes: settingsStore.get('show_column_types', false) as boolean,
      /** Alignment of the values of numeric columns in the results grids */
      numberAlignment: (isNumberAlignment(storedNumberAlignment) ? storedNumberAlignment : 'right') as NumberAlignment,
      /** Rows kept of each result of the query tabs (0 = all): a whole huge result exceeds the memory of the app */
      queryResultsLimit: settingsStore.get('query_results_limit', 100000) as number,
      /** Queries kept in the history of each connection (0 = history off): lowering it trims a connection at its next query */
      queryHistorySize: settingsStore.get('query_history_size', 1000) as number,
      /** Toolbar of the query tabs (run, commit, save...) above or below the editor */
      queryToolbarPosition: (isQueryToolbarPosition(storedQueryToolbarPosition) ? storedQueryToolbarPosition : 'top') as QueryToolbarPosition,
      autoComplete: settingsStore.get('auto_complete', true) as boolean,
      lineWrap: settingsStore.get('line_wrap', true) as boolean,
      executeSelected: settingsStore.get('execute_selected', true) as boolean,
      /** Commit mode of new query tabs: auto commit, or manual commit (each tab can still switch) */
      defaultAutocommit: settingsStore.get('default_autocommit', true) as boolean,
      /** Code editors close brackets and quotes as they are typed */
      autoCloseBrackets: settingsStore.get('auto_close_brackets', true) as boolean,
      /** Case of the keywords, functions and data types written by "format query" */
      formatKeywordCase: (isKeywordCase(storedKeywordCase) ? storedKeywordCase : 'upper') as KeywordCase,
      /** Indentation of the code editors and of "format query" */
      editorIndentation: (isIndentation(storedIndentation) ? storedIndentation : '4') as Indentation,
      applicationTheme: settingsStore.get('application_theme', defaultAppTheme) as ApplicationTheme,
      editorFontSize: (isFontSize(storedEditorFontSize) ? storedEditorFontSize : 'medium') as EditorFontSize,
      uiFontSize: (isFontSize(storedUiFontSize) ? storedUiFontSize : 'medium') as UiFontSize,
      /** Interface and editor text sizes move together. Never saved yet: linked if they are the same */
      fontSizesLinked: settingsStore.get('font_sizes_linked', storedUiFontSize === storedEditorFontSize) as boolean,
      /** Interface font: the bundled one, the system one, or uiFontCustom (see libs/fonts) */
      uiFont: (isFontMode(storedUiFont) ? storedUiFont : 'default') as FontMode,
      /** Family of the custom interface font, kept while another font is chosen */
      uiFontCustom: settingsStore.get('ui_font_custom', '') as string,
      /** Code editor font: the bundled one, the system one, or editorFontCustom (see libs/fonts) */
      editorFont: (isFontMode(storedEditorFont) ? storedEditorFont : 'default') as FontMode,
      /** Family of the custom code editor font, kept while another font is chosen */
      editorFontCustom: settingsStore.get('editor_font_custom', '') as string,
      restoreTabs: settingsStore.get('restore_tabs', true) as boolean,
      disableBlur: settingsStore.get('disable_blur', false) as boolean,
      chartPatterns: settingsStore.get('chart_patterns', false) as boolean,
      /** Reduced motion: like the system, or always / never (see libs/reducedMotion) */
      reduceMotion: (isReduceMotion(storedReduceMotion) ? storedReduceMotion : 'system') as ReduceMotion,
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
      exportDirectory: settingsStore.get('export_directory', null) as string | null,
      /** CSV options of the last export: proposed by the next one, used as they are by what has no dialog (copied rows, processes) */
      csvOptions: (isCsvOptions(storedCsvOptions) ? storedCsvOptions : { ...DEFAULT_CSV_OPTIONS }) as ExportRowsArgs['csvOptions']
   }),
   actions: {
      changeLocale (locale: AvailableLocale) {
         this.locale = locale;
         i18n.global.locale.value = locale;
         settingsStore.set('locale', this.locale);
      },
      changeCsvOptions (options: ExportRowsArgs['csvOptions']) {
         if (!isCsvOptions(options)) return;
         this.csvOptions = { ...options };
         settingsStore.set('csv_options', { ...options });
      },
      changePageSize (limit: number) {
         this.dataTabLimit = limit;
         settingsStore.set('data_tab_limit', this.dataTabLimit);
      },
      changeDataTypeColors (enabled: boolean) {
         this.dataTypeColors = enabled;
         settingsStore.set('data_type_colors', this.dataTypeColors);
      },
      changeConfirmRowEdits (enabled: boolean) {
         this.confirmRowEdits = enabled;
         settingsStore.set('confirm_row_edits', this.confirmRowEdits);
      },
      changeShowRowNumbers (enabled: boolean) {
         this.showRowNumbers = enabled;
         settingsStore.set('show_row_numbers', this.showRowNumbers);
      },
      changeShowColumnTypes (enabled: boolean) {
         this.showColumnTypes = enabled;
         settingsStore.set('show_column_types', this.showColumnTypes);
      },
      changeNumberAlignment (val: NumberAlignment) {
         this.numberAlignment = isNumberAlignment(val) ? val : 'right';
         settingsStore.set('number_alignment', this.numberAlignment);
      },
      changeQueryResultsLimit (limit: number) {
         this.queryResultsLimit = limit;
         settingsStore.set('query_results_limit', this.queryResultsLimit);
      },
      changeQueryHistorySize (size: number) {
         this.queryHistorySize = size;
         settingsStore.set('query_history_size', this.queryHistorySize);
      },
      changeAllowPrerelease (allow: boolean) {
         this.allowPrerelease = allow;
         settingsStore.set('allow_prerelease', this.allowPrerelease);
      },
      updateNotificationsTimeout (timeout: number) {
         this.notificationsTimeout = timeout;
         settingsStore.set('notifications_timeout', this.notificationsTimeout);
      },
      changeKeepErrorNotifications (val: boolean) {
         this.keepErrorNotifications = val;
         settingsStore.set('keep_error_notifications', this.keepErrorNotifications);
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
      changeQueryToolbarPosition (val: QueryToolbarPosition) {
         this.queryToolbarPosition = isQueryToolbarPosition(val) ? val : 'top';
         settingsStore.set('query_toolbar_position', this.queryToolbarPosition);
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
      changeDefaultAutocommit (val: boolean) {
         this.defaultAutocommit = val;
         settingsStore.set('default_autocommit', this.defaultAutocommit);
      },
      changeAutoCloseBrackets (val: boolean) {
         this.autoCloseBrackets = val;
         settingsStore.set('auto_close_brackets', this.autoCloseBrackets);
      },
      changeFormatKeywordCase (val: KeywordCase) {
         this.formatKeywordCase = isKeywordCase(val) ? val : 'upper';
         settingsStore.set('format_keyword_case', this.formatKeywordCase);
      },
      changeEditorIndentation (val: Indentation) {
         this.editorIndentation = isIndentation(val) ? val : '4';
         settingsStore.set('editor_indentation', this.editorIndentation);
      },
      changeApplicationTheme (theme: string) {
         this.applicationTheme = theme;
         settingsStore.set('application_theme', this.applicationTheme);
      },
      /** Sets the interface text size, and the editor one when the sizes are linked */
      changeUiFontSize (size: UiFontSize) {
         this.uiFontSize = isFontSize(size) ? size : 'medium';
         settingsStore.set('ui_font_size', this.uiFontSize);
         if (this.fontSizesLinked && this.editorFontSize !== this.uiFontSize) {
            this.editorFontSize = this.uiFontSize;
            settingsStore.set('editor_font_size', this.editorFontSize);
         }
      },
      /** Moves the interface text size (and the editor one, if linked) one step up (1) or down (-1), or back to the default (0) */
      stepUiFontSize (direction: -1 | 0 | 1) {
         if (direction === 0) return this.changeUiFontSize('medium');
         const sizes = Object.keys(fontSizeScales) as UiFontSize[];
         const index = Math.max(0, sizes.indexOf(this.uiFontSize));
         const next = sizes[Math.min(sizes.length - 1, Math.max(0, index + direction))];
         if (next !== this.uiFontSize) this.changeUiFontSize(next);
      },
      /** Sets the editor text size, and the interface one when the sizes are linked */
      changeEditorFontSize (size: EditorFontSize) {
         if (this.fontSizesLinked) return this.changeUiFontSize(size);
         this.editorFontSize = isFontSize(size) ? size : 'medium';
         settingsStore.set('editor_font_size', this.editorFontSize);
      },
      /** Linking the text sizes brings the editor to the interface size */
      changeFontSizesLinked (val: boolean) {
         this.fontSizesLinked = val;
         settingsStore.set('font_sizes_linked', val);
         if (val) this.changeUiFontSize(this.uiFontSize);
      },
      changeUiFont (val: FontMode) {
         this.uiFont = isFontMode(val) ? val : 'default';
         settingsStore.set('ui_font', this.uiFont);
      },
      changeUiFontCustom (family: string) {
         this.uiFontCustom = (family ?? '').trim();
         settingsStore.set('ui_font_custom', this.uiFontCustom);
      },
      changeEditorFont (val: FontMode) {
         this.editorFont = isFontMode(val) ? val : 'default';
         settingsStore.set('editor_font', this.editorFont);
      },
      changeEditorFontCustom (family: string) {
         this.editorFontCustom = (family ?? '').trim();
         settingsStore.set('editor_font_custom', this.editorFontCustom);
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
      changeReduceMotion (val: ReduceMotion) {
         this.reduceMotion = isReduceMotion(val) ? val : 'system';
         settingsStore.set('reduce_motion', this.reduceMotion);
      },
      changeDisableBlur (val: boolean) {
         this.disableBlur = val;
         settingsStore.set('disable_blur', this.disableBlur);
      },
      changeChartPatterns (val: boolean) {
         this.chartPatterns = val;
         settingsStore.set('chart_patterns', this.chartPatterns);
      },
      updateShortcuts (shortcuts: ShortcutRecord[]) {
         this.shortcuts = shortcuts;
      },
      changeDefaultCopyType (type: string) {
         this.defaultCopyType = type;
         settingsStore.set('default_copy_type', this.defaultCopyType);
      },
      /** Applies the settings of an imported .antares file (see libs/dataBackup) through their setters */
      applyImportedSettings (incoming: Record<string, unknown>) {
         const setters: Record<PortableSetting, (value: never) => void> = {
            locale: (value: string) => {
               if (Object.keys(i18n.global.messages.value).includes(value)) this.changeLocale(value as AvailableLocale);
            },
            allowPrerelease: this.changeAllowPrerelease,
            notificationsTimeout: this.updateNotificationsTimeout,
            keepErrorNotifications: this.changeKeepErrorNotifications,
            dataTabLimit: this.changePageSize,
            dataTypeColors: this.changeDataTypeColors,
            confirmRowEdits: this.changeConfirmRowEdits,
            showRowNumbers: this.changeShowRowNumbers,
            showColumnTypes: this.changeShowColumnTypes,
            numberAlignment: this.changeNumberAlignment,
            queryResultsLimit: this.changeQueryResultsLimit,
            queryHistorySize: this.changeQueryHistorySize,
            queryToolbarPosition: this.changeQueryToolbarPosition,
            autoComplete: this.changeAutoComplete,
            lineWrap: this.changeLineWrap,
            executeSelected: this.changeExecuteSelected,
            defaultAutocommit: this.changeDefaultAutocommit,
            autoCloseBrackets: this.changeAutoCloseBrackets,
            formatKeywordCase: this.changeFormatKeywordCase,
            editorIndentation: this.changeEditorIndentation,
            fontSizesLinked: this.changeFontSizesLinked,
            uiFontSize: this.changeUiFontSize,
            editorFontSize: this.changeEditorFontSize,
            uiFont: this.changeUiFont,
            uiFontCustom: this.changeUiFontCustom,
            editorFont: this.changeEditorFont,
            editorFontCustom: this.changeEditorFontCustom,
            restoreTabs: this.changeRestoreTabs,
            disableBlur: this.changeDisableBlur,
            chartPatterns: this.changeChartPatterns,
            reduceMotion: this.changeReduceMotion,
            defaultCopyType: this.changeDefaultCopyType,
            aiEnabled: this.changeAiEnabled,
            aiSaveChats: this.changeAiSaveChats
         };
         for (const [key, value] of importableSettings(incoming, this.$state))
            setters[key](value as never);
      }
   }
});
