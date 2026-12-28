import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, Extension, Prec } from '@codemirror/state';
import {
   crosshairCursor,
   drawSelection,
   dropCursor,
   EditorView,
   highlightActiveLine,
   highlightActiveLineGutter,
   highlightSpecialChars,
   keymap,
   lineNumbers,
   rectangularSelection
} from '@codemirror/view';

import { aceKeymap, yieldingToAppShortcuts } from './keymap';
import { searchPanel } from './searchPanel';

/**
 * Closing brackets and quotes typed for the user (setting), with Backspace deleting
 * an empty pair: off, Backspace deletes one character only
 */
export const autoCloseBracketsExtension = (enabled: boolean): Extension => enabled
   ? [closeBrackets(), Prec.high(keymap.of(yieldingToAppShortcuts(closeBracketsKeymap)))]
   : [];

export interface BaseSetupOptions {
   gutter?: boolean;
   /** Gutter right after the line numbers */
   lineMarks?: Extension;
   /** Accessible name of the editable area */
   label?: string;
}

/** Editing behaviour shared by every editor (mirrors Ace's defaults). The indentation comes from the settings (see indentation.ts) */
export const baseSetup = ({ gutter = true, lineMarks = [], label }: BaseSetupOptions = {}): Extension => [
   gutter ? [lineNumbers(), highlightActiveLineGutter(), lineMarks, foldGutter()] : [],
   label ? EditorView.contentAttributes.of({ 'aria-label': label }) : [],
   highlightSpecialChars(),
   history(),
   drawSelection(),
   dropCursor(),
   EditorState.allowMultipleSelections.of(true),
   indentOnInput(),
   bracketMatching(),
   rectangularSelection(),
   crosshairCursor(),
   highlightActiveLine(),
   highlightSelectionMatches(),
   searchPanel(),
   keymap.of(yieldingToAppShortcuts([
      ...aceKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      indentWithTab
   ])),
   EditorView.theme({
      '&': { height: '100%' },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { overflow: 'auto' }
   })
];
