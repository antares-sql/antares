---
name: ux-check
description: Use after implementing or changing anything users see in the renderer (src/renderer components, stores that drive UI, styles, visible i18n strings), before calling the work done, committing or proposing a merge; also when asked whether a feature is usable, simple or complete from the user's side.
---

# UX check

Antares wins on **usability and simplicity**: a feature is done when a user gets it right the first time, without
reading anything, and it stays pleasant the tenth time. Tests and code review prove the code works; they do not see
an empty chart, a toast on every run or a toolbar on three lines. Only using the real app does.

This check complements [DESIGN.md](../../../DESIGN.md) (*Checklist for UI changes*: patterns, themes, i18n,
accessibility), which still applies: here the question is **"would a user find this simple and complete?"**

If the change has nothing a user can see (types, tests, comments, a refactor with identical output), say so in one
line and stop.

## 1. Scope

```bash
git diff --stat <base>..HEAD -- src/renderer src/common   # what changed
```

List the **user flows** the change touches (e.g. "run a query, switch to Chart, change type, save the tab"),
including the ones it only indirectly affects (other tabs, settings, saved files, the AI agent tools).

## 2. Use it in the real app

Drive the compiled app with the `run-app` skill (`node scripts/appDriver.js start --build`), on the docker test
DBs with their **sample databases** (pagila, sakila, chinook, Northwind...): real data, never `SELECT 1`.
Default window (1024×800). Take a screenshot for every state you judge, and **read it**.

For each flow, as a user who never saw the feature:

1. **First use**: what appears without touching anything. Are the defaults the right choice for most people?
2. **Every input class** the feature meets: 0 rows, 1 row, thousands of rows; NULL; long and Unicode text;
   dates and timestamps as each engine returns them (PostgreSQL `timestamptz` strings with microseconds and offset,
   MySQL `DATETIME` strings, Date objects); decimals returned as strings; duplicate column names, joins and aliases.
   At least two engines when the data comes from the database.
3. **Repetition**: do it again and again: change the input, run again, switch tabs and come back, restart the app.
   Anything that resets, nags (toasts, confirmations) or gets lost along the way?
4. **Light theme**, and a narrow tab (explorer bar wide, or split tabs).
5. **Keyboard**: Tab/arrows/Escape through the new UI; then click everything and check no focus ring appears.
6. **Zoom in** on every new row of icons and text (buttons, open menus and selects, labels with an icon) and
   compare the icon's vertical center with the text's: a 1–2 px offset is not visible in a full-window screenshot.
   `node scripts/appDriver.js ss <name> "<selector>" 3` captures only that element at 3× the pixels, without
   resizing anything (an open select or menu stays open).

## 3. The questions

| Lens | Ask |
|---|---|
| Correct | Does it show the right thing with every input above? A blank or wrong result is a bug, not a UX nit. |
| Names | Do labels match what the user sees elsewhere (grid headers, not driver keys like `table.column`; app terms, not code terms)? |
| Defaults | Without touching anything, is it right and calm? Decoration on by default (patterns, animations, extra series) is noise. |
| Repetition | The tenth time: no warning for a normal action, no lost choices, the view the user picked stays. |
| Space | At 1024px does it fit in as few rows as possible, with no control alone on a line? German strings fit? Long values cut with a tooltip? |
| Placement | Is each action where its siblings live (DESIGN.md *Where actions live*)? Extend an existing menu before adding a button. |
| Alignment | Every icon centered vertically on the text next to it (buttons, menu and select items, labels, list rows, toolbars): a frequent defect, invisible at normal size. Check it on a zoomed screenshot. |
| Consistency | Same look and behavior as the controls next to it (a multi-select styled as the selects, same heights and paddings, theme colors in popups and tooltips). |
| Discoverability | Options the data doesn't suit: shown disabled with the reason, not hidden. Nothing important only in a tooltip. |
| Feedback | Loading state, errors that say what to do, success toasts only when nothing else shows the result. |
| Expectations | What would a user of DBeaver, DataGrip or TablePlus look for here? Split essentials (missing them feels broken) from extras (SQL already does it, or rare). |

## 4. Report

In the user's language, in this order:

1. **Verdict**: one line (ready / ready after the fixes below / not usable yet).
2. **Bugs**: wrong or missing results, with the input that triggers them and the cause if found.
3. **UX problems**: each with what the user sees, where (screenshot), the proposed fix and its cost.
4. **Missing features**: essentials vs extras, and which you would leave to SQL.
5. **What works**: one line, so the user knows what was covered.
6. The proposed order of the fixes, then ask which to do.

Fix nothing before the user picks, unless they already said to proceed on their own. Each fix: a failing test
first when the logic is testable, then a new screenshot of the same state.

## Common mistakes

- Judging from code or a single screenshot of the happy path: the bugs were in the second run, the other engine,
  the 1,000th row.
- Testing with one hand-made row instead of the sample databases.
- Passing icon and text alignment on a full-window screenshot: check it zoomed, in every place the icon appears
  (closed select and its list, menu items, buttons).
- Calling a toast "feedback" when it fires on every normal action.
- Hiding what doesn't apply instead of disabling it with a reason.
- Adding a new button or row of controls when an existing menu or toolbar has room.
- Listing every possible feature as missing: the user needs the few that would make it feel incomplete.
