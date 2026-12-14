/**
 * Split editor: the tabs of a workspace are one list, each tab belongs to the left (0) or right (1) group.
 * The workspace is split only while both groups have tabs: when a group empties, its tabs join the other one.
 * `selectedTab` is the active tab (shortcuts, saving, breadcrumbs), `inactiveGroupTab` the tab shown by the other group.
 */
export type TabGroup = 0 | 1;

export interface GroupedTab {
   uid: string;
   group?: TabGroup;
}

export interface TabSelection {
   selectedTab: string;
   inactiveGroupTab?: string;
}

export const isTabChanged = (hasLoaded: boolean, original: unknown, local: unknown): boolean =>
   hasLoaded && JSON.stringify(original) !== JSON.stringify(local);

export const isCurrentTabLoad = (
   requestId: number,
   currentRequestId: number,
   requestSchema: string,
   currentSchema: string,
   requestElement: string,
   currentElement: string
): boolean => requestId === currentRequestId &&
   requestSchema === currentSchema &&
   requestElement === currentElement;

export const tabGroup = (tab: GroupedTab): TabGroup => tab?.group === 1 ? 1 : 0;

export const isSplit = (tabs: GroupedTab[]) => tabs.some(tab => tabGroup(tab) === 1) && tabs.some(tab => tabGroup(tab) === 0);

/** Keep the right group mounted while its last tab is being dragged to the left */
export const isSplitLayout = (tabs: GroupedTab[], draggedGroup?: TabGroup) => isSplit(tabs) || draggedGroup === 1;

export const groupTabs = <T extends GroupedTab>(tabs: T[], group: TabGroup) => tabs.filter(tab => tabGroup(tab) === group);

/** With a single group left all the tabs go back to the left one (the same array when nothing changes) */
export const normalizeGroups = <T extends GroupedTab>(tabs: T[]): T[] => {
   if (isSplit(tabs) || !tabs.some(tab => tab.group !== undefined)) return tabs;
   return tabs.map(tab => {
      if (tab.group === undefined) return tab;
      const { group, ...rest } = tab; // eslint-disable-line @typescript-eslint/no-unused-vars
      return rest as T;
   });
};

/** Group of the active tab: new tabs open there */
export const activeGroup = (tabs: GroupedTab[], selectedTab: string): TabGroup =>
   tabGroup(tabs.find(tab => tab.uid === selectedTab));

/**
 * Tab shown by a group: the active tab if it is there, otherwise the one the group was showing,
 * otherwise its last tab
 */
export const shownTab = (tabs: GroupedTab[], group: TabGroup, { selectedTab, inactiveGroupTab }: TabSelection): string => {
   const inGroup = groupTabs(tabs, group);
   if (!inGroup.length) return null;
   if (inGroup.some(tab => tab.uid === selectedTab)) return selectedTab;
   if (inGroup.some(tab => tab.uid === inactiveGroupTab)) return inactiveGroupTab;
   return inGroup[inGroup.length - 1].uid;
};

/** Selecting a tab of the other group makes that group active: the old active tab stays shown there */
export const selectInGroups = (tabs: GroupedTab[], selection: TabSelection, uid: string): TabSelection => {
   const target = tabs.find(tab => tab.uid === uid);
   const current = tabs.find(tab => tab.uid === selection.selectedTab);

   if (target && current && tabGroup(target) !== tabGroup(current))
      return { selectedTab: uid, inactiveGroupTab: current.uid };

   return { selectedTab: uid, inactiveGroupTab: selection.inactiveGroupTab };
};

/**
 * Moves a tab to the end of a group and activates it; the group left keeps showing what it showed
 * (or its last tab when the moved one was shown there)
 */
export const moveToGroup = <T extends GroupedTab>(tabs: T[], selection: TabSelection, uid: string, group: TabGroup) => {
   const moved = tabs.find(tab => tab.uid === uid);
   if (!moved) return { tabs, selection };

   const source = tabGroup(moved);
   const sourceShown = shownTab(tabs, source, selection);
   const others = tabs.filter(tab => tab.uid !== uid);
   const nextTabs = normalizeGroups([...others, { ...moved, group }]);

   const otherGroup: TabGroup = tabGroup(nextTabs.find(tab => tab.uid === uid)) === 1 ? 0 : 1;
   const otherShown = sourceShown !== uid && source === otherGroup ? sourceShown : null;

   return {
      tabs: nextTabs,
      selection: {
         selectedTab: uid,
         inactiveGroupTab: otherShown || shownTab(nextTabs, otherGroup, { selectedTab: uid, inactiveGroupTab: selection.inactiveGroupTab })
      }
   };
};

/**
 * Tab to select after the active one was closed: the one shown by the other group if the closed tab's
 * group is gone, otherwise the last tab of that group
 */
export const selectionAfterClose = (tabs: GroupedTab[], selection: TabSelection, closedGroup: TabGroup): string => {
   if (!tabs.length) return null;
   if (isSplit(tabs)) {
      const inGroup = groupTabs(tabs, closedGroup);
      return inGroup[inGroup.length - 1].uid;
   }
   if (tabs.some(tab => tab.uid === selection.inactiveGroupTab)) return selection.inactiveGroupTab;
   return tabs[tabs.length - 1].uid;
};
