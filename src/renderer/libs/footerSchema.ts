import type { Workspace } from '@/stores/workspaces';

/**
 * Schema shown in the footer: the one of the tab in use or, with no tab, the one selected in the explorer.
 * Not the breadcrumbs with a tab open: a click on a schema of the explorer changes them, and the tab stays.
 */
export const footerSchema = (workspace?: Pick<Workspace, 'tabs' | 'selectedTab' | 'breadcrumbs'>): string | null => {
   const tab = workspace?.tabs.find(({ uid }) => uid === workspace.selectedTab);
   if (!tab) return workspace?.breadcrumbs.schema || null;
   // A comparison has two schemas, both in the tab
   return tab.type === 'schema-diff' ? null : tab.schema || null;
};
