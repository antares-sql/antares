# Overwrite mask for date and time inputs

## Why

Date, time and datetime values are edited in a text input with a `v-mask` mask. `v-mask`
reformats the whole value at every key: a digit typed in the middle pushes the following ones
forward, so changing the year of `2024-01-05 10:20:30` corrupts the time. `v-mask` is also a
Vue 2 library, unmaintained, used through a compatibility shim in `src/renderer/index.ts`.

## Goals

- Typing a digit in the middle of the value replaces the digit under the cursor; nothing shifts.
- The field keeps working like a single text input: free caret, mouse selection, select all and
  retype, copy and paste, separators inserted automatically as today.
- ↑/↓ change the part under the cursor (year, month, day, hour, minutes, seconds, fraction).
- Same behavior in the three places that use a mask today; `v-mask` is removed.

## Non-goals

- Validating the value (e.g. 31 February): the database keeps rejecting invalid values, as today.
- Changing how values are read, formatted or saved (`common/libs/dates.ts`, `editOFF`).
- A date picker or segmented editor.

## Approaches

- **Overwrite mask (picked):** our own directive on a normal text input. Fixes the shifting
  digits and keeps the single-input feel, which is what matters to the user.
- Segmented editor that looks like one field (as `<input type="datetime-local">`): more powerful,
  but the caret no longer moves freely and copy/paste gets awkward.
- Free text validated on blur: simplest, but loses the guidance of the mask.
- Maintained Vue 3 mask libraries (maska, …) insert digits like `v-mask` does: they don't fix it.
  Native date inputs don't support microseconds, time zones, MySQL zero dates or `YYYY-MM-DD`.

## Design

A directive `v-mask` (same name, so templates don't change) in `src/renderer/directives/mask.ts`,
with the pure editing logic in a separate module (`src/renderer/libs/maskedInput.ts`) so it can be
unit tested without a DOM. Masks keep today's syntax: `#` digit, `X` sign (`+`/`-`), anything else
a literal separator, e.g. `####-##-## ##:##:##.###X##`. A `false` mask disables the directive.

The value is always a prefix of the mask (as today, so an empty field fills up while typing):

| Action | Result |
|---|---|
| Digit, caret in the middle | Replaces the digit at the caret (skipping separators), caret moves after it |
| Digit, caret at the end | Appends it, adding the separators before it |
| Digit with a selection | Selection reaching the end: deletes it and appends. Selection inside: overwrites from its start |
| Non-accepted character | Ignored (letters in digit slots, digits in a sign slot) |
| Backspace / Delete at the end | Removes the last digit and the separators left before it, as today |
| Backspace / Delete in the middle | Replaces the digit with `0`, caret moves left / right: the following digits never shift |
| Selection + Backspace / Delete | Reaching the end: truncates. Inside: digits become `0` |
| Paste | Characters filtered and applied from the caret with the same rules: a full value pasted over the whole selection replaces it |
| ↑ / ↓ | Changes by 1 the part under the caret, wrapping within its range (month 12 → 01, year unchanged); day clamped to 31, hours 0–23, minutes and seconds 0–59, fraction and year by their digits. On the sign, toggles `+`/`-` |
| Undo / redo (Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Edit menu) | Work as in any input, one step per change (`v-mask` broke them) |

Every change replaces only the affected range through `document.execCommand('insertText')`
(select the range, insert the new characters, place the caret): the edit goes into the browser's
own undo history, so undo/redo and the Electron Edit menu keep working, and the resulting native
`input` event keeps `v-model` in sync. The directive intercepts typing in `beforeinput` and must
ignore the `beforeinput` raised by its own `execCommand` (re-entrancy guard). `execCommand` is
deprecated but implemented by Chromium, whose version ships with Electron; the unit tests of the
pure module don't depend on it, a check in the real app does.

The three uses: `WorkspaceTabQueryTableRow.vue` (grid cells), `FakerSelect.vue` (manual values of
the fake rows modal), `WorkspaceTabPropsSchedulerTimingModal.vue` (scheduler dates). The grid
already ignores its own keys while a cell is edited, so ↑/↓ are free there.

## Builder's calls (to check)

- Backspace in the middle writes `0` instead of a placeholder (`_`): the value stays well formed.
- ↑/↓ wrap within the part without carrying to the next one, like the native date inputs; the day
  is not clamped to the month length (no validation, see non-goals).
- Accessibility: the input stays a plain text input with its label; no new announcements.
- Undo through the native history (`execCommand`) instead of a history of our own, which the
  Edit menu of Electron wouldn't reach.
- Tests: unit tests of the editing module, plus a check in the real app (grid cell edit,
  typing in the middle, ↑/↓, paste, undo/redo).
