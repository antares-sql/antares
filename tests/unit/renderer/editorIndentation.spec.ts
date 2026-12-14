import { indentUnit } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';

import { indentationExtension, isIndentation } from '@/libs/editor/indentation';

const stateWith = (indent: '2' | '4' | 'tab') => EditorState.create({ extensions: indentationExtension(indent) });

describe('indentationExtension', () => {
   it('sets the indent unit and the tab size of the editor', () => {
      expect(stateWith('2').facet(indentUnit)).toBe('  ');
      expect(stateWith('2').tabSize).toBe(2);
      expect(stateWith('4').facet(indentUnit)).toBe('    ');
      expect(stateWith('4').tabSize).toBe(4);
      expect(stateWith('tab').facet(indentUnit)).toBe('\t');
      expect(stateWith('tab').tabSize).toBe(4);
   });
});

describe('isIndentation', () => {
   it('accepts only the offered indentations', () => {
      expect(['2', '4', 'tab'].every(isIndentation)).toBe(true);
      expect(isIndentation(4)).toBe(false);
      expect(isIndentation('8')).toBe(false);
   });
});
