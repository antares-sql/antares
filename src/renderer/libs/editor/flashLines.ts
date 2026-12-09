import { RangeSet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView } from '@codemirror/view';

/*
 * Lines changed by the AI agent flash for a moment (class `cm-ai-flash`, animated in CSS),
 * so the user sees what the agent touched, not only that it did.
 */

const setFlash = StateEffect.define<number[]>();
const clearFlash = StateEffect.define<null>();
const flashMark = Decoration.line({ class: 'cm-ai-flash' });

const flashField = StateField.define<DecorationSet>({
   create: () => Decoration.none,
   update (value, tr) {
      value = value.map(tr.changes);
      for (const effect of tr.effects) {
         if (effect.is(clearFlash)) value = Decoration.none;
         else if (effect.is(setFlash)) {
            const { doc } = tr.state;
            const lines = [...new Set(effect.value)].filter(n => n >= 1 && n <= doc.lines).sort((a, b) => a - b);
            value = RangeSet.of(lines.map(n => flashMark.range(doc.line(n).from)));
         }
      }
      return value;
   },
   provide: field => EditorView.decorations.from(field)
});

export const flashLinesExtension = flashField;

/** Highlights the given 1-based lines, then removes the highlight after `ms` */
export function flashLines (view: EditorView, lines: number[], ms = 1200) {
   if (!lines.length) return;
   view.dispatch({ effects: setFlash.of(lines) });
   setTimeout(() => view.dispatch({ effects: clearFlash.of(null) }), ms);
}
