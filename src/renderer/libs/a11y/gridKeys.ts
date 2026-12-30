/**
 * Whether a key pressed now is for a grid that listens to the whole window. The focus is nowhere after a cell was edited,
 * and the keys are still its own; but not those of a field, of a window opened over it or of a text selected elsewhere
 */
export const isGridKey = (grid: HTMLElement | null) => {
   if (!grid || document.querySelector('.modal.active')) return false;
   const focused = document.activeElement;
   if (focused && focused !== document.body && !grid.contains(focused)) return false;
   const selection = window.getSelection();
   return !selection?.toString() || grid.contains(selection.anchorNode);
};
