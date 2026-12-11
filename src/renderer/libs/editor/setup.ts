import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, Extension } from '@codemirror/state';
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

export interface BaseSetupOptions {
   gutter?: boolean;
   /** Accessible name of the editable area */
   label?: string;
}

/** Editing behaviour shared by every editor (mirrors Ace's defaults). The indentation comes from the settings (see indentation.ts) */
export const baseSetup = ({ gutter = true, label }: BaseSetupOptions = {}): Extension => [
   gutter ? [lineNumbers(), highlightActiveLineGutter(), foldGutter()] : [],
   label ? EditorView.contentAttributes.of({ 'aria-label': label }) : [],
   highlightSpecialChars(),
   history(),
   drawSelection(),
   dropCursor(),
   EditorState.allowMultipleSelections.of(true),
   indentOnInput(),
   bracketMatching(),
   closeBrackets(),
   rectangularSelection(),
   crosshairCursor(),
   highlightActiveLine(),
   highlightSelectionMatches(),
   searchPanel(),
   keymap.of(yieldingToAppShortcuts([
      ...aceKeymap,
      ...closeBracketsKeymap,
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
