/** Text size steps shared by the interface and the code editors, as a ratio of the default size */
export const fontSizeScales = { xsmall: 0.8, small: 0.9, medium: 1, large: 1.1, xlarge: 1.2, xxlarge: 1.3 } as const;
export type FontSize = keyof typeof fontSizeScales;

export const isFontSize = (size: string): size is FontSize => size in fontSizeScales;

const scaleSizes = (base: number) => Object.fromEntries(
   Object.entries(fontSizeScales).map(([size, scale]) => [size, Math.round(base * scale * 10) / 10])
) as Record<FontSize, number>;

/** Root font size of the interface in px: everything sized in rem scales with it (Spectre base is 20px) */
export const uiFontSizes = scaleSizes(20);

/** Font size of the code editors in px */
export const editorFontSizes = scaleSizes(14);
