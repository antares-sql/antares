/** Sections of the settings modal, in order: shown in its side navigation and in the command palette */
export const SETTINGS_TABS: { tab: string; i18n: string; icon: string }[] = [
   { tab: 'general', i18n: 'application.general', icon: 'cog' },
   { tab: 'appearance', i18n: 'application.appearance', icon: 'palette' },
   { tab: 'editor', i18n: 'application.editor', icon: 'code' },
   { tab: 'shortcuts', i18n: 'application.shortcuts', icon: 'keyboard' },
   { tab: 'ai', i18n: 'ai.agents', icon: 'robot' },
   { tab: 'data', i18n: 'application.data', icon: 'database' },
   { tab: 'update', i18n: 'application.update', icon: 'download' },
   { tab: 'changelog', i18n: 'application.changelog', icon: 'list-bullets' },
   { tab: 'about', i18n: 'application.about', icon: 'info' }
];
