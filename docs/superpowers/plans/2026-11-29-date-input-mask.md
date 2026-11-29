# Overwrite Mask for Date and Time Inputs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `v-mask` with our own `v-mask` directive that overwrites digits instead of shifting them, changes the part under the caret with ↑/↓ and keeps native undo/redo.

**Architecture:** A pure module computes, from mask + value + selection + user action, the single range edit to apply (`MaskEdit`). A thin directive intercepts `beforeinput`/`keydown`, asks the module for the edit and applies it with `document.execCommand` so it lands in Chromium's undo history and fires the native `input` event `v-model` listens to.

**Tech Stack:** Vue 3 directive (TypeScript), Vitest (node environment) for the pure module, `scripts/appDriver.js` for the real-app check.

**Spec:** `docs/superpowers/specs/2026-11-29-date-input-mask-design.md`

## Global Constraints

- Mask syntax unchanged: `#` digit, `X` sign (`+`/`-`), any other character a literal separator; `false` disables the directive.
- Directive name stays `mask` (templates in `WorkspaceTabQueryTableRow.vue`, `FakerSelect.vue`, `WorkspaceTabPropsSchedulerTimingModal.vue` don't change).
- `v-mask` is removed from `package.json` and from `src/renderer/untyped.d.ts`.
- No validation of impossible dates; no change to how values are formatted or saved.
- Code style: 3 spaces, single quotes, semicolons (`npm run lint:fix`). Commits: Conventional Commits, no co-author trailer.

## Review Focus

- Value longer than the mask (e.g. a DB value with more fraction digits than the mask): editing must not throw; digits past the mask are left as they are, typing at the end is ignored.
- Caret on a separator when typing a digit: the digit goes into the next digit slot, never replaces the separator.
- Paste of a value with different separators (`2024/01/05`): separators that don't match are dropped, digits still land in their slots.
- ↑/↓ on a part not completely typed yet (`2024-0`): no change, no exception.
- Composition/IME and drag-and-drop inputs (`insertCompositionText`, `insertFromDrop`): must not corrupt the value (drop is blocked, composition is treated like typing its final text).

---

### Task 1: Pure mask editing module

**Files:**
- Create: `src/renderer/libs/maskedInput.ts`
- Test: `tests/unit/renderer/maskedInput.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface MaskEdit { start: number; end: number; text: string; caret: number }
  // Replace value.slice(start, end) with text, then put the caret at `caret` (index in the new value).
  export const maskInsert: (mask: string, value: string, selStart: number, selEnd: number, input: string) => MaskEdit | null;
  export const maskDelete: (mask: string, value: string, selStart: number, selEnd: number, direction: 'backward' | 'forward') => MaskEdit | null;
  export const maskStep: (mask: string, value: string, caret: number, delta: 1 | -1) => MaskEdit | null;
  ```
  `null` means "nothing to change" (the caller still blocks the native action).

Rules (from the spec):
- `maskInsert` processes `input` one character at a time from the caret. If the selection reaches the end of the value, the value is first truncated at `selStart`; otherwise the caret starts at `selStart` and the selected characters are not cleared.
  - A character equal to the mask literal at the caret position: caret moves past it (appending it if at the end).
  - A digit for a `#` slot / `+` `-` for an `X` slot: overwrites the character there, or appends it (with the literals between the end of the value and the slot) when at the end. Literals before a slot are skipped first.
  - Anything else, or a position past the end of the mask: ignored.
  - The whole input produces one `MaskEdit` (the smallest range covering the changes) so paste is one undo step.
- `maskDelete`: if the range (the selection, or one slot before/after the caret when collapsed) reaches the end of the value, truncate it at its start and also drop trailing literals; otherwise replace each digit in the range with `0` (signs unchanged), caret at the start of the range for `backward`, after the replaced slot for `forward` (collapsed case) or at the range end (selection).
- `maskStep`: the part under the caret is the run of `#` slots containing the caret (or ending right before it), or the `X` slot. Range by the literal before the run: no literal and 4 digits → year 0–9999; after `-`: first month 1–12, then day 1–31; at start or after a space with 2 digits → hours 0–23; after `:` → 0–59; after `.` → 0…10ⁿ−1 (n digits); after `X` → 0–14. Wrap within the range (12+1 → 1, 0−1 → 23), keep the digit count (zero padded). `X` slot toggles `+`/`-`. Part not fully typed → `null`. Caret stays where it was.

- [ ] **Step 1: Write the failing tests** in `tests/unit/renderer/maskedInput.spec.ts`, with a helper `apply(value, edit)` returning `{ value, caret }`:

```ts
const DT = '####-##-## ##:##:##';
const DT6Z = '####-##-## ##:##:##.######X##';

it('overwrites the year without touching the time', () => {
   expect(apply('2024-01-05 10:20:30', maskInsert(DT, '2024-01-05 10:20:30', 3, 3, '5'))).toEqual({ value: '2025-01-05 10:20:30', caret: 4 });
});
it('skips the separator under the caret', () => {
   expect(apply('2024-01-05', maskInsert('####-##-##', '2024-01-05', 4, 4, '1'))).toEqual({ value: '2024-11-05', caret: 6 });
});
it('appends with the separators, as v-mask did', () => {
   expect(apply('2024', maskInsert(DT, '2024', 4, 4, '0'))).toEqual({ value: '2024-0', caret: 6 });
});
it('replaces everything when the selection reaches the end', () => {
   expect(apply('2024-01-05', maskInsert('####-##-##', '2024-01-05', 0, 10, '1999-12-31'))).toEqual({ value: '1999-12-31', caret: 10 });
});
it('keeps digits and drops other separators of a paste', () => {
   expect(apply('', maskInsert('####-##-##', '', 0, 0, '2024/01/05'))).toEqual({ value: '2024-01-05', caret: 10 });
});
it('ignores letters and input past the mask', () => {
   expect(maskInsert('####-##-##', '2024-01-05', 10, 10, '7')).toBeNull();
   expect(maskInsert('####-##-##', '2024-01-05', 2, 2, 'a')).toBeNull();
});
it('ignores digits past a mask shorter than the value', () => {
   expect(maskInsert('##:##:##', '10:20:30.123', 12, 12, '4')).toBeNull();
});
it('accepts only + and - in a sign slot', () => {
   expect(apply('10:20:30', maskInsert('##:##:##X##', '10:20:30', 8, 8, '-'))).toEqual({ value: '10:20:30-', caret: 9 });
   expect(maskInsert('##:##:##X##', '10:20:30', 8, 8, '5')).toBeNull();
});
it('Backspace in the middle writes 0 and does not shift', () => {
   expect(apply('2024-01-05 10:20:30', maskDelete(DT, '2024-01-05 10:20:30', 4, 4, 'backward'))).toEqual({ value: '2020-01-05 10:20:30', caret: 3 });
});
it('Delete in the middle writes 0 and moves right', () => {
   expect(apply('2024-11-05', maskDelete('####-##-##', '2024-11-05', 5, 5, 'forward'))).toEqual({ value: '2024-01-05', caret: 6 });
});
it('Backspace at the end shortens and drops trailing separators', () => {
   expect(apply('2024-0', maskDelete(DT, '2024-0', 6, 6, 'backward'))).toEqual({ value: '2024', caret: 4 });
});
it('deleting a selection inside writes zeros', () => {
   expect(apply('2024-01-05', maskDelete('####-##-##', '2024-01-05', 0, 4, 'backward'))).toEqual({ value: '0000-01-05', caret: 0 });
});
it.each([
   [DT, '2024-12-05 10:20:30', 6, 1, '2024-01-05 10:20:30'],   // month wraps, year unchanged
   [DT, '2024-01-05 00:20:30', 12, -1, '2024-01-05 23:20:30'], // hours wrap
   [DT, '2024-01-31 10:20:30', 9, 1, '2024-01-01 10:20:30'],   // day wraps at 31
   [DT, '2024-01-05 10:59:30', 15, 1, '2024-01-05 10:00:30'],
   [DT, '0000-01-05 10:20:30', 2, -1, '9999-01-05 10:20:30'],
   [DT6Z, '2024-01-05 10:20:30.999999+01', 22, 1, '2024-01-05 10:20:30.000000+01'],
   [DT6Z, '2024-01-05 10:20:30.000000+01', 26, 1, '2024-01-05 10:20:30.000000-01'],
   [DT6Z, '2024-01-05 10:20:30.000000+14', 28, 1, '2024-01-05 10:20:30.000000+00']
])('maskStep(%s, %s, caret %i, %i)', (mask, value, caret, delta, expected) => {
   expect(apply(value, maskStep(mask, value, caret, delta as 1 | -1))).toEqual({ value: expected, caret });
});
it('does not step a part not typed yet', () => {
   expect(maskStep(DT, '2024-0', 6, 1)).toBeNull();
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test -- tests/unit/renderer/maskedInput.spec.ts`
Expected: FAIL, cannot resolve `@/libs/maskedInput`.

- [ ] **Step 3: Implement `maskInsert`, `maskDelete`, `maskStep` in `src/renderer/libs/maskedInput.ts`** following the rules above; keep it DOM-free.

- [ ] **Step 4: Run to verify it passes**

Run: `npm test -- tests/unit/renderer/maskedInput.spec.ts`
Expected: all tests pass. Then `npx eslint src/renderer/libs/maskedInput.ts tests/unit/renderer/maskedInput.spec.ts` clean.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/libs/maskedInput.ts tests/unit/renderer/maskedInput.spec.ts
git commit -m "feat(UI): overwrite editing logic for masked date inputs"
```

### Task 2: `v-mask` directive and removal of the `v-mask` package

**Files:**
- Create: `src/renderer/directives/mask.ts`
- Modify: `src/renderer/index.ts` (drop the `VueMaskDirective` import and the `vMaskV2`/`vMaskV3` shim, register `vMask`)
- Modify: `src/renderer/untyped.d.ts` (drop `declare module 'v-mask'`), `package.json` + lockfile (`npm uninstall v-mask`)

**Interfaces:**
- Consumes: `maskInsert`, `maskDelete`, `maskStep`, `MaskEdit` (Task 1).
- Produces: `export const vMask: Directive<HTMLInputElement, string | false>` registered as `.directive('mask', vMask)`.

- [ ] **Step 1: Implement `vMask`** in `src/renderer/directives/mask.ts`:
  - `mounted`: add `beforeinput` and `keydown` listeners; store the current mask on the element (e.g. a `WeakMap<HTMLInputElement, string | false>`); `updated` refreshes it; `unmounted` removes the listeners.
  - `beforeinput` (mask set, not re-entrant): `insertText`/`insertCompositionText` → `maskInsert(e.data)`; `insertFromPaste` → `maskInsert(e.dataTransfer.getData('text/plain'))`; `deleteContentBackward`/`deleteByCut`/`deleteWordBackward` → `maskDelete(..., 'backward')`; `deleteContentForward`/`deleteWordForward` → `maskDelete(..., 'forward')`; `historyUndo`/`historyRedo` → let through; any other type → `preventDefault()` only. For handled types: `preventDefault()`, then apply the edit if not `null`. Cut must still copy: on `deleteByCut` the copy has already happened, so only the deletion is replaced.
  - `keydown` ArrowUp/ArrowDown without Alt/Ctrl/Meta/Shift → `preventDefault()`, `maskStep(..., caret, ArrowUp ? 1 : -1)`, apply.
  - `applyEdit(el, edit)`: set a re-entrancy flag, `el.setSelectionRange(edit.start, edit.end)`, `document.execCommand(edit.text ? 'insertText' : 'delete', false, edit.text)` (skip when the range is empty and the text is empty), `el.setSelectionRange(edit.caret, edit.caret)`, clear the flag.
- [ ] **Step 2: Wire it** in `src/renderer/index.ts` (import `{ vMask } from '@/directives/mask'`, sorted with the other directives), remove the shim, remove the `v-mask` type declaration, `npm uninstall --no-audit --no-fund v-mask`.
- [ ] **Step 3: Verify build and checks**

Run: `npx tsc --noEmit -p .` (no errors), `npm run lint` (clean), `npm test` (all pass), `grep -rn "v-mask'" src` (only template attributes `v-mask=`, no import).

- [ ] **Step 4: Commit**

```bash
git add src/renderer/directives/mask.ts src/renderer/index.ts src/renderer/untyped.d.ts package.json package-lock.json
git commit -m "feat(UI): date and time inputs overwrite digits instead of shifting them"
```

### Task 3: Check in the real app

**Files:** none (fix in the files above if something fails, with a test in Task 1's spec when the bug is in the pure module).

- [ ] **Step 1:** Use the `run-app` skill (`node scripts/appDriver.js start --build`) on a SQLite connection; create a table with `DATE`, `DATETIME` and `TIME` columns (via a query tab) and one row.
- [ ] **Step 2:** Double-click the DATETIME cell, place the caret on the year (click or Home + →), type a digit, press Enter; the saved value has the new year and the same time (screenshot).
- [ ] **Step 3:** In the same cell: ↑ on the month, Backspace in the middle, Ctrl+Z (value back), Ctrl+Y (redo), paste a full value over select-all; each result matches the spec table.
- [ ] **Step 4:** Open the fake rows modal (manual value on the DATETIME column) and type a value from empty: separators appear as before.
- [ ] **Step 5:** Report the results; commit any fixes with their tests.
