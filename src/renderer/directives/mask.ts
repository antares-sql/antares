import { Directive } from 'vue';

import { maskDelete, MaskEdit, maskInsert, maskStep } from '@/libs/maskedInput';

/**
 * Input mask for dates and times in overwrite mode (`v-mask="'####-##-## ##:##:##'"`, `false` to disable):
 * a typed digit replaces the one under the caret, ↑/↓ change the part under the caret.
 * Edits are applied with execCommand, so they go into the browser's undo history (Ctrl+Z / Ctrl+Y and the
 * Edit menu keep working) and fire the native `input` event that v-model listens to.
 * The editing rules are in libs/maskedInput.ts.
 */
const masks = new WeakMap<HTMLInputElement, string | false>();
let isApplying = false;

const applyEdit = (input: HTMLInputElement, edit: MaskEdit) => {
   isApplying = true;
   try {
      if (edit.start !== edit.end || edit.text) {
         input.setSelectionRange(edit.start, edit.end);
         document.execCommand(edit.text ? 'insertText' : 'delete', false, edit.text);
      }
      input.setSelectionRange(edit.caret, edit.caret);
   }
   finally {
      isApplying = false;
   }
};

const onBeforeInput = (event: InputEvent) => {
   const input = event.target as HTMLInputElement;
   const mask = masks.get(input);
   // Undo/redo replay the browser's own history; composition (IME) can't be cancelled
   if (!mask || isApplying || ['historyUndo', 'historyRedo', 'insertCompositionText'].includes(event.inputType)) return;

   event.preventDefault();
   const { value, selectionStart: start, selectionEnd: end } = input;
   let edit: MaskEdit | null = null;

   switch (event.inputType) {
      case 'insertText':
      case 'insertReplacementText':
         edit = maskInsert(mask, value, start, end, event.data ?? event.dataTransfer?.getData('text/plain') ?? '');
         break;
      case 'insertFromPaste':
         edit = maskInsert(mask, value, start, end, event.dataTransfer?.getData('text/plain') ?? event.data ?? '');
         break;
      case 'deleteContentBackward':
      case 'deleteWordBackward':
      case 'deleteByCut': // The text has already been copied: only the deletion is replaced
         edit = maskDelete(mask, value, start, end, 'backward');
         break;
      case 'deleteContentForward':
      case 'deleteWordForward':
         edit = maskDelete(mask, value, start, end, 'forward');
         break;
      // Anything else (drop, line breaks, formatting) is blocked
   }

   if (edit) applyEdit(input, edit);
};

const onKeydown = (event: KeyboardEvent) => {
   if (!['ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

   const input = event.target as HTMLInputElement;
   const mask = masks.get(input);
   if (!mask) return;

   event.preventDefault();
   const edit = maskStep(mask, input.value, input.selectionStart, event.key === 'ArrowUp' ? 1 : -1);
   if (edit) applyEdit(input, edit);
};

export const vMask: Directive<HTMLInputElement, string | false> = {
   mounted (el, binding) {
      masks.set(el, binding.value);
      el.addEventListener('beforeinput', onBeforeInput);
      el.addEventListener('keydown', onKeydown);
   },
   updated (el, binding) {
      masks.set(el, binding.value);
   },
   unmounted (el) {
      masks.delete(el);
      el.removeEventListener('beforeinput', onBeforeInput);
      el.removeEventListener('keydown', onKeydown);
   }
};
