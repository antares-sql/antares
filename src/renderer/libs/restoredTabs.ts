import { normalizeGroups } from './tabGroups';

interface RestorableTab {
   uid: string;
   group?: 0 | 1;
   autorun?: boolean;
   type?: string;
   elementType?: string;
}

/** "Edit view" used to save its tabs as the ones of a table: wrong icon, and left open when the view was deleted */
const viewTypes: Record<string, string> = {
   'view-props': 'view',
   'materialized-view-props': 'materializedView'
};

/**
 * Tabs saved by the previous session, ready to be shown again.
 * `autorun` runs a query once, when its tab is created (e.g. "Run routine" opens a `CALL` tab): it is saved with the
 * tab, so restored tabs drop it, or every start of the app would run those queries again.
 */
export const restoreTabs = <T extends RestorableTab>(tabs: T[]): T[] =>
   normalizeGroups(tabs).map(tab => ({
      ...tab,
      ...(tab.autorun ? { autorun: false } : {}),
      ...(viewTypes[tab.type] ? { elementType: viewTypes[tab.type] } : {})
   }));
