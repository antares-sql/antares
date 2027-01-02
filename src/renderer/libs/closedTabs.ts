/**
 * Tabs closed by the user, newest first, to open them again. Kept in memory only, until the app is closed.
 */
interface ClosableTab {
   uid: string;
   type?: string;
   database?: string;
   schema?: string;
   elementName?: string;
   elementType?: string;
   overload?: string;
   content?: string;
   filePath?: string;
   autorun?: boolean;
   isChanged?: boolean;
   selected?: boolean;
   group?: 0 | 1;
   ai?: unknown;
}

export const MAX_CLOSED_TABS = 10;

/** Two tabs on the same thing: only one can be open. Queries are always different */
export const isSameElement = (a: ClosableTab, b: ClosableTab) => a.type !== 'query' &&
   a.type?.replace('temp-', '') === b.type?.replace('temp-', '') &&
   a.database === b.database &&
   a.schema === b.schema &&
   a.elementName === b.elementName &&
   a.elementType === b.elementType &&
   a.overload === b.overload;

export const isEmptyQuery = (tab: ClosableTab) => tab.type === 'query' && !tab.filePath && !tab.content?.trim();

/**
 * What is kept of a closed tab, null when there is nothing to open again: a new element, whose form is gone.
 * A temporary tab comes back as permanent, a query never runs by itself and the AI agent has no access to it.
 */
export const closedTab = <T extends ClosableTab>(tab: T): T | null => {
   if (tab.type?.startsWith('new-')) return null;

   const { group, ai, selected, ...kept } = tab; // eslint-disable-line @typescript-eslint/no-unused-vars
   return { ...kept, type: tab.type?.replace('temp-', ''), autorun: false, isChanged: false } as T;
};

/**
 * Adds a tab to the closed ones. An empty query is kept as the last one, hidden by `getClosedTabs`: the editor
 * saves the text a moment after it is typed, so it can arrive when the tab is already closed.
 */
export const addClosedTab = <T extends ClosableTab>(closed: T[], tab: T): T[] => {
   const kept = closedTab(tab);
   if (!kept) return closed;
   return [kept, ...closed.filter(other => other.uid !== kept.uid && !isEmptyQuery(other) && !isSameElement(other, kept))].slice(0, MAX_CLOSED_TABS);
};
