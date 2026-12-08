import { describe, expect, it } from 'vitest';

import {
   activeGroup,
   GroupedTab,
   isCurrentTabLoad,
   isSplit,
   isSplitLayout,
   isTabChanged,
   moveToGroup,
   normalizeGroups,
   selectInGroups,
   selectionAfterClose,
   shownTab
} from '@/libs/tabGroups';

const tabs = (spec: string): GroupedTab[] => // "a b | c d": a, b on the left, c, d on the right
   spec.split('|').flatMap((side, group) => side.trim().split(/\s+/).filter(Boolean).map(uid => group ? { uid, group: 1 as const } : { uid }));

const layout = (list: GroupedTab[]) => {
   const left = list.filter(tab => tab.group !== 1).map(tab => tab.uid).join(' ');
   const right = list.filter(tab => tab.group === 1).map(tab => tab.uid).join(' ');
   return right ? `${left} | ${right}` : left;
};

describe('tab groups', () => {
   it('does not treat an object as changed before its data has loaded', () => {
      expect(isTabChanged(false, { sql: 'stored definition' }, { sql: '' })).toBe(false);
   });

   it('reports object changes only after the stored baseline has loaded', () => {
      expect(isTabChanged(true, { sql: 'stored definition' }, { sql: 'edited definition' })).toBe(true);
      expect(isTabChanged(true, { sql: 'stored definition' }, { sql: 'stored definition' })).toBe(false);
   });

   it('rejects responses from an outdated tab data request', () => {
      expect(isCurrentTabLoad(1, 2, 'schema', 'schema', 'routine', 'routine')).toBe(false);
      expect(isCurrentTabLoad(2, 2, 'schema', 'schema', 'old', 'new')).toBe(false);
      expect(isCurrentTabLoad(2, 2, 'schema', 'schema', 'routine', 'routine')).toBe(true);
   });

   it('is split only while both groups have tabs', () => {
      expect(isSplit(tabs('a b'))).toBe(false);
      expect(isSplit(tabs('a | b'))).toBe(true);
      expect(isSplit(tabs('| b'))).toBe(false);
   });

   it('keeps the right group mounted until a drag from it ends', () => {
      expect(isSplitLayout(tabs('a b'), 1)).toBe(true);
      expect(isSplitLayout(tabs('a b'), 0)).toBe(false);
      expect(isSplitLayout(tabs('a b'))).toBe(false);
   });

   it('moves the tabs of a lone right group to the left one', () => {
      expect(normalizeGroups(tabs('| a b'))).toEqual([{ uid: 'a' }, { uid: 'b' }]);
      const split = tabs('a | b');
      expect(normalizeGroups(split)).toBe(split);
   });

   it('opens new tabs in the group of the active tab', () => {
      expect(activeGroup(tabs('a | b'), 'b')).toBe(1);
      expect(activeGroup(tabs('a | b'), 'a')).toBe(0);
      expect(activeGroup(tabs('a'), 'missing')).toBe(0);
   });

   it('shows the active tab, then the last shown one, then the last tab of a group', () => {
      const list = tabs('a b | c d');
      expect(shownTab(list, 1, { selectedTab: 'c' })).toBe('c');
      expect(shownTab(list, 1, { selectedTab: 'a', inactiveGroupTab: 'c' })).toBe('c');
      expect(shownTab(list, 1, { selectedTab: 'a', inactiveGroupTab: 'gone' })).toBe('d');
      expect(shownTab(tabs('a b'), 1, { selectedTab: 'a' })).toBe(null);
   });

   it('keeps the old active tab shown when the other group is selected', () => {
      const list = tabs('a b | c d');
      expect(selectInGroups(list, { selectedTab: 'a', inactiveGroupTab: 'd' }, 'c')).toEqual({ selectedTab: 'c', inactiveGroupTab: 'a' });
      expect(selectInGroups(list, { selectedTab: 'a', inactiveGroupTab: 'd' }, 'b')).toEqual({ selectedTab: 'b', inactiveGroupTab: 'd' });
   });

   it('splits by moving a tab to the right group', () => {
      const { tabs: moved, selection } = moveToGroup(tabs('a b c'), { selectedTab: 'b' }, 'b', 1);
      expect(layout(moved)).toBe('a c | b');
      expect(selection).toEqual({ selectedTab: 'b', inactiveGroupTab: 'c' });
   });

   it('keeps showing the tab of the group a background tab leaves', () => {
      const { tabs: moved, selection } = moveToGroup(tabs('a b c | d'), { selectedTab: 'a', inactiveGroupTab: 'd' }, 'c', 1);
      expect(layout(moved)).toBe('a b | d c');
      expect(selection).toEqual({ selectedTab: 'c', inactiveGroupTab: 'a' });
   });

   it('joins the groups when the last tab of one leaves it', () => {
      const { tabs: moved, selection } = moveToGroup(tabs('a b | c'), { selectedTab: 'c', inactiveGroupTab: 'a' }, 'c', 0);
      expect(layout(moved)).toBe('a b c');
      expect(selection.selectedTab).toBe('c');

      const { tabs: joined } = moveToGroup(tabs('a | b c'), { selectedTab: 'a', inactiveGroupTab: 'b' }, 'a', 1);
      expect(layout(joined)).toBe('b c a');
   });

   it('selects a tab of the same group after closing the active one', () => {
      expect(selectionAfterClose(tabs('a b | c d'), { selectedTab: 'x', inactiveGroupTab: 'a' }, 1)).toBe('d');
      expect(selectionAfterClose(tabs('a b c'), { selectedTab: 'x', inactiveGroupTab: 'b' }, 1)).toBe('b');
      expect(selectionAfterClose(tabs('a b'), { selectedTab: 'x' }, 0)).toBe('b');
      expect(selectionAfterClose([], { selectedTab: 'x' }, 0)).toBe(null);
   });
});
