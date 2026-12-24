// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { installCheckboxActivation } from '@/libs/a11y/checkboxes';

const settled = () => new Promise(resolve => setTimeout(resolve, 30));

describe('checkbox and switch activation', () => {
   let label: HTMLLabelElement;
   let input: HTMLInputElement;
   let toggles: number;

   beforeAll(() => installCheckboxActivation());

   beforeEach(() => {
      document.body.innerHTML = '<label class="form-switch"><input type="checkbox" checked><i class="form-icon"></i></label>';
      label = document.querySelector('label');
      input = document.querySelector('input');
      toggles = 0;
   });

   /**
    * `@click.prevent` on the label with `:checked` on the input. On a real key press Vue patches the DOM right after
    * the listener, before the browser undoes the check of the canceled click; with click() it would be later: patch at once
    */
   const controlled = () => {
      let model = input.checked;
      label.addEventListener('click', event => {
         event.preventDefault();
         toggles++;
         model = !model;
         input.checked = model;
      });
   };

   it('shows the new state when the input of a controlled switch is activated (Space, screen readers)', async () => {
      controlled();
      input.click();
      await settled();
      expect([toggles, input.checked]).toEqual([1, false]);

      input.click();
      await settled();
      expect([toggles, input.checked]).toEqual([2, true]);
   });

   it('leaves a click on the label of a controlled switch as it is', async () => {
      controlled();
      label.querySelector('i').click();
      await settled();
      expect([toggles, input.checked]).toEqual([1, false]);
   });

   it('toggles a native checkbox once, with its change event', async () => {
      input.addEventListener('change', () => toggles++);
      input.click();
      await settled();
      expect([toggles, input.checked]).toEqual([1, false]);

      label.click();
      await settled();
      expect([toggles, input.checked]).toEqual([2, true]);
   });

   it('does nothing on a disabled checkbox', async () => {
      controlled();
      input.disabled = true;
      input.click();
      await settled();
      expect([toggles, input.checked]).toEqual([0, true]);
   });

   it('does nothing on the label of a disabled checkbox, also disabled by its fieldset', async () => {
      controlled();
      input.disabled = true;
      label.querySelector('i').click();
      await settled();
      expect([toggles, input.checked]).toEqual([0, true]);

      input.disabled = false;
      const fieldset = document.createElement('fieldset');
      fieldset.disabled = true;
      document.body.append(fieldset);
      fieldset.append(label);
      label.click();
      await settled();
      expect([toggles, input.checked]).toEqual([0, true]);

      fieldset.disabled = false;
      label.click();
      await settled();
      expect([toggles, input.checked]).toEqual([1, false]);
   });
});
