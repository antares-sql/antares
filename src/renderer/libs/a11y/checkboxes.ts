/**
 * Many switches and checkboxes are controlled: `@click.prevent` on the label changes the state, `:checked` on the
 * input shows it. A click on the label works; one on the input itself (Space, screen readers) doesn't: the browser
 * checks it, Vue updates it, then the browser undoes the check of the canceled click and the old state stays visible.
 * Here the click on the input is replaced by one on its label, so every way to activate it is the same.
 * A label is never disabled: with its input disabled (or in a disabled fieldset) the click stops here.
 */
const LABELS = 'label.form-switch, label.form-checkbox';

export const installCheckboxActivation = () => {
   // A click on the label of a native checkbox makes the browser click the input: that one goes on
   let labelClicked = false;

   document.addEventListener('click', event => {
      const target = event.target as Element;
      const label = target.closest?.<HTMLLabelElement>(LABELS);
      if (!label) return;

      if (label.querySelector('input[type="checkbox"]')?.matches(':disabled')) {
         event.preventDefault();
         event.stopPropagation();
         return;
      }

      if (!target.matches('input[type="checkbox"]')) {
         labelClicked = true;
         setTimeout(() => {
            labelClicked = false;
         });
         return;
      }
      if (labelClicked) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      // Once the browser has undone the check
      setTimeout(() => label.click());
   }, true);
};
