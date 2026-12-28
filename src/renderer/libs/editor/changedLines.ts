import { Chunk, diff } from '@codemirror/merge';
import { ChangeSet, EditorState, Extension, StateEffect, StateField, Text, Transaction } from '@codemirror/state';
import { EditorView, gutter, GutterMarker } from '@codemirror/view';

/*
 * Bar beside the line numbers on the lines that differ from the saved text (the file, the routine in the database...),
 * as in VS Code: added, modified, and a triangle where lines were deleted.
 */

export type LineChange = 'added' | 'modified' | 'deletedAbove' | 'deletedBelow';

/** Changed lines of the document, from the start of the first one to the start of the one after the last. Empty where lines were deleted */
interface Hunk {
   from: number;
   to: number;
   change: 'added' | 'modified' | 'deleted';
}

interface Changes {
   /** Saved text, null when there is none to compare with */
   original: Text | null;
   chunks: readonly Chunk[];
   hunks: Hunk[];
}

const DIFF_CONFIG = { scanLimit: 500, timeout: 200 };

// Both texts are compared with an empty line more at the end: without it, a line added or deleted
// at the end would make the one before look modified
const END = Text.of(['', '']);
const withEnd = (text: Text) => text.append(END);

const toOriginal = (text: string | null) => text === null ? null : withEnd(Text.of(text.split(/\r\n?|\n/)));

const originalEffect = StateEffect.define<Text | null>();

/** Changes the saved text the lines are compared with (null: no marks) */
export const setOriginal = (text: string | null) => originalEffect.of(toOriginal(text));

/** Beyond these lines a chunk is taken as it is: a text replaced as a whole has nothing to tell apart */
const MAX_CHUNK_LINES = 2000;

const linesOf = (text: Text, from: number, to: number) => from === to ? [] : text.sliceString(from, to - 1).split('\n');

/** The chunks come from a comparison of characters, and can include lines that are the same: here they are compared by line */
const chunkHunks = (chunk: Chunk, original: Text, doc: Text): Hunk[] => {
   const { fromA, toA, fromB, toB } = chunk;
   if (fromA === toA) return [{ from: fromB, to: toB, change: 'added' }];
   if (fromB === toB) return [{ from: fromB, to: toB, change: 'deleted' }];

   const before = linesOf(original, fromA, toA);
   const after = linesOf(doc, fromB, toB);
   if (before.length + after.length > MAX_CHUNK_LINES) return [{ from: fromB, to: toB, change: 'modified' }];

   // A character for each different line, to compare the lines as if they were a text
   const codes = new Map<string, string>();
   const encode = (lines: string[]) => lines.map(line => {
      if (!codes.has(line)) codes.set(line, String.fromCharCode(0x100 + codes.size));
      return codes.get(line);
   }).join('');
   const changes = diff(encode(before), encode(after));

   const starts = [fromB];
   for (const line of after) starts.push(starts[starts.length - 1] + line.length + 1);
   return changes.map(change => ({
      from: starts[change.fromB],
      to: starts[change.toB],
      change: change.fromA === change.toA ? 'added' : change.fromB === change.toB ? 'deleted' : 'modified'
   }));
};

const toChanges = (original: Text, chunks: readonly Chunk[], doc: Text): Changes => ({
   original,
   chunks,
   hunks: chunks.flatMap(chunk => chunkHunks(chunk, original, doc))
});

const compare = (original: Text | null, doc: Text): Changes => {
   if (!original) return { original, chunks: [], hunks: [] };
   const text = withEnd(doc);
   return toChanges(original, Chunk.build(original, text, DIFF_CONFIG), text);
};

/** The changes of a transaction, for the text with the line more */
const changesWithEnd = ({ changes, startState }: Transaction) => {
   const list: { from: number; to: number; insert: Text }[] = [];
   changes.iterChanges((from, to, _fromB, _toB, insert) => list.push({ from, to, insert }));
   return ChangeSet.of(list, startState.doc.length + END.length);
};

const changesField = StateField.define<Changes>({
   create: () => ({ original: null, chunks: [], hunks: [] }),
   update (value, transaction) {
      for (const effect of transaction.effects)
         if (effect.is(originalEffect)) return compare(effect.value, transaction.newDoc);

      if (!transaction.docChanged || !value.original) return value;
      // Only around what changed: comparing the whole text at every key is slow on large scripts
      const text = withEnd(transaction.newDoc);
      return toChanges(value.original, Chunk.updateB(value.chunks, value.original, text, changesWithEnd(transaction), DIFF_CONFIG), text);
   }
});

/** What changed in the line that starts at `from` */
export const lineChange = (state: EditorState, from: number): LineChange | null => {
   const { to } = state.doc.lineAt(from);
   let deleted: LineChange | null = null;
   for (const hunk of state.field(changesField).hunks) {
      if (hunk.from > to + 1) break;
      if (hunk.change !== 'deleted') {
         if (hunk.from <= from && hunk.to > from) return hunk.change;
      }
      else if (hunk.from === from) deleted = 'deletedAbove';
      else if (hunk.from > state.doc.length && to === state.doc.length) deleted = 'deletedBelow';
   }
   return deleted;
};

class ChangeMarker extends GutterMarker {
   constructor (readonly change: LineChange) {
      super();
      this.elementClass = `cm-changed-line cm-line-${change}`;
   }

   eq (other: ChangeMarker) {
      return other.change === this.change;
   }
}

const markers: Record<LineChange, ChangeMarker> = {
   added: new ChangeMarker('added'),
   modified: new ChangeMarker('modified'),
   deletedAbove: new ChangeMarker('deletedAbove'),
   deletedBelow: new ChangeMarker('deletedBelow')
};

export const changedLines = (original: string | null): Extension => [
   changesField.init(state => compare(toOriginal(original), state.doc)),
   gutter({
      class: 'cm-changes-gutter',
      renderEmptyElements: true,
      lineMarker: (view, line) => markers[lineChange(view.state, line.from)] ?? null,
      lineMarkerChange: update => update.startState.field(changesField) !== update.state.field(changesField)
   }),
   EditorView.baseTheme({
      '.cm-changes-gutter': {
         width: '6px'
      },
      '.cm-changes-gutter .cm-gutterElement': {
         position: 'relative',
         padding: '0'
      },
      '.cm-changed-line::before': {
         content: '""',
         position: 'absolute',
         left: '0'
      },
      '.cm-line-added::before, .cm-line-modified::before': {
         top: '0',
         bottom: '0',
         width: '3px'
      },
      '.cm-line-added::before': {
         backgroundColor: 'var(--success)'
      },
      // The color of the cells changed and not saved
      '.cm-line-modified::before': {
         backgroundColor: 'var(--warning)'
      },
      '.cm-line-deletedAbove::before, .cm-line-deletedBelow::before': {
         zIndex: '1',
         border: '4px solid transparent',
         borderRightWidth: '0',
         borderLeft: '5px solid var(--error)'
      },
      '.cm-line-deletedAbove::before': {
         top: '-4px'
      },
      '.cm-line-deletedBelow::before': {
         bottom: '-4px'
      }
   })
];
