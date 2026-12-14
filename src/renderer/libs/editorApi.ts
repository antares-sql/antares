/**
 * Methods exposed by the QueryEditor component (via `defineExpose`).
 * Components must use these instead of the underlying editor instance,
 * so the editor engine can be swapped without touching them.
 */
export interface EditorApi {
   getValue: () => string;
   /** Replaces the whole content of the editor */
   setValue: (value: string) => void;
   getSelectedText: () => string;
   /** Cursor position as an offset from the start of the content */
   getCursorIndex: () => number;
   /** Selects the text between two offsets, scrolls to it and focuses the editor */
   selectRange?: (from: number, to: number) => void;
   focus: () => void;
   /** Recomputes the editor layout after its container has been resized */
   resize: () => void;
   /** Formats the whole content with the SQL formatter of the workspace engine */
   format: () => void;
   /** Highlights some lines (1-based) for a moment, e.g. the ones the AI agent changed */
   flashLines?: (lines: number[]) => void;
}
