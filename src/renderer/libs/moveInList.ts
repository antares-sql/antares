import { nextTick } from 'vue';

import { isKeyboardModality } from '@/libs/a11y/inputModality';

/** True when the item can go one place up (-1) or down (1) without passing `first`, the first free position */
export const canMoveInList = <T>(list: T[], item: T, direction: number, first = 0) => {
   const index = list.indexOf(item);
   const target = index + direction;
   return index >= 0 && target >= first && target < list.length;
};

/** Moves the item one place up (-1) or down (1) in the list itself, as when its row is dragged */
export const moveInList = <T>(list: T[], item: T, direction: number, first = 0) => {
   if (!canMoveInList(list, item, direction, first)) return;
   const index = list.indexOf(item);
   list.splice(index + direction, 0, ...list.splice(index, 1));
};

/**
 * Gives the focus back to the cell the context menu was opened on: a row that changes place loses it,
 * and from the keyboard it could not be moved again
 */
export const refocusCell = async (event: MouseEvent) => {
   if (!isKeyboardModality()) return;
   const cell = (event.target as HTMLElement).closest<HTMLElement>('.td');
   await nextTick();
   cell?.focus();
};
