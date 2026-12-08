export interface ResizeRect {
   left: number;
   right: number;
   width: number;
}

export const getExplorebarWidth = (pointerX: number, rect: ResizeRect, rtl: boolean) =>
   rtl ? rect.right - pointerX : pointerX - rect.left;

export const getAiPanelWidth = (pointerX: number, rect: ResizeRect, rtl: boolean) =>
   rtl ? pointerX - rect.left : rect.right - pointerX;

export const getTabGroupsRatio = (pointerX: number, rect: ResizeRect, rtl: boolean) => {
   const distance = rtl ? rect.right - pointerX : pointerX - rect.left;
   return rect.width ? distance / rect.width : 0.5;
};
