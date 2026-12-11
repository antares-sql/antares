import { indentUnit } from '@codemirror/language';
import { EditorState, Extension } from '@codemirror/state';

/** Indentation of the code editors and of "format query": 2 or 4 spaces, or a tab */
export type Indentation = '2' | '4' | 'tab';

export const INDENTATIONS: Indentation[] = ['2', '4', 'tab'];

export const isIndentation = (value: unknown): value is Indentation =>
   INDENTATIONS.includes(value as Indentation);

/** Width of a tab character, in columns */
const TAB_WIDTH = 4;

const indentWidth = (indent: Indentation) => indent === '2' ? 2 : TAB_WIDTH;

/** Text inserted by one level of indentation */
export const indentText = (indent: Indentation) => indent === 'tab' ? '\t' : ' '.repeat(indentWidth(indent));

export const indentationExtension = (indent: Indentation): Extension => [
   EditorState.tabSize.of(indentWidth(indent)),
   indentUnit.of(indentText(indent))
];

/** sql-formatter options of the same indentation */
export const formatterIndentation = (indent: Indentation) => ({
   tabWidth: indentWidth(indent),
   useTabs: indent === 'tab'
});
