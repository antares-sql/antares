/** Ways to run the query of a tab: the menu of the Run button and the context menu of the editor show the same */
export type QueryRunAction = 'run-selection' | 'run-at-cursor' | 'explain';

export interface QueryRunItem {
   action: QueryRunAction;
   i18n: string;
   icon: string;
   /** A separator above it */
   separated?: boolean;
}

export interface QueryRunState {
   hasSelection: boolean;
   hasQueryAtCursor: boolean;
   /** The engine explains queries */
   canExplain: boolean;
}

export const QUERY_RUN_ITEMS: QueryRunItem[] = [
   { action: 'run-selection', i18n: 'application.runSelectedQuery', icon: 'select-all+play' },
   { action: 'run-at-cursor', i18n: 'application.runQueryAtCursor', icon: 'text-cursor+play' },
   { action: 'explain', i18n: 'database.explainQuery', icon: 'list+search', separated: true }
];

/** The items of an engine: "Explain query" only where it explains */
export const queryRunItems = (state: QueryRunState) => QUERY_RUN_ITEMS.filter(item => item.action !== 'explain' || state.canExplain);

/** Whether an item can be chosen now: running a selection needs one, the others a query at the cursor or a selection */
export function isQueryRunItemEnabled (item: QueryRunItem, state: QueryRunState): boolean {
   if (item.action === 'run-selection') return state.hasSelection;
   if (item.action === 'run-at-cursor') return state.hasQueryAtCursor;
   return state.hasSelection || state.hasQueryAtCursor;
}
