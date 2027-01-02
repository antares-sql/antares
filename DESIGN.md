# DESIGN.md

UI guidelines for **Antares SQL**. Their purpose is to keep new screens consistent with the existing ones.
Read this before adding or changing anything in `src/renderer/`. For architecture, commands and code conventions see [AGENTS.md](AGENTS.md).

**Golden rule:** before writing new markup or CSS, find the closest existing screen and copy its structure.
Antares is a dense desktop tool, not a web page. Keep it compact, keyboard-friendly and the same in both themes.

## Foundations

### Styling stack

- **Spectre.css** is the base framework (grid, forms, buttons, menus, modals, tabs, tooltips, empty states).
  It is vendored in [src/renderer/scss/spectre/](src/renderer/scss/spectre/) (0.5.9, MIT, upstream is unmaintained): it is our code now, fix it there instead of overriding it.
  Use its classes first: `columns`/`column col-*`, `form-group`, `form-label`, `form-input`, `btn`, `menu`, `tile`, `empty`, `tooltip`, `d-flex`, `text-*`, `m*-*`/`p*-*`.
- Global overrides and helpers live in [src/renderer/scss/main.scss](src/renderer/scss/main.scss). Theme colors are **tokens** (CSS custom properties):
  their values live **only** in [themes/dark-theme.scss](src/renderer/scss/themes/dark-theme.scss) and [themes/light-theme.scss](src/renderer/scss/themes/light-theme.scss),
  the rules that use them in [themes/_theme-rules.scss](src/renderer/scss/themes/_theme-rules.scss) (one set of rules for every theme).
- Every SFC style block automatically gets `@/scss/_variables.scss` and a `$platform` variable (injected by `sass-loader` in `webpack.renderer.config.js`). Do not import them again.
- Component styles: `<style lang="scss" scoped>` by default. Use an unscoped block only when you must style children that Spectre or a teleported element renders. In that case, prefix every selector with the component's root class.

### Color

| Token | Value | Use |
|---|---|---|
| `var(--primary-color)` | `#e36929` by default | Accent: primary buttons, active tab underline, focus rings, links, selection, SQL keywords |
| `var(--primary-color-dark)` | primary darkened 30% | Hover/pressed state of the accent |
| `var(--primary-color-shadow)` | primary at 20% alpha | Default of `--focus-ring-color`. Focus ring: `box-shadow: 0 0 0 var(--focus-ring-width) var(--focus-ring-color)` |
| `var(--success)` (`$success-color`) | `#32b643` | Connected state, success notifications |
| `var(--warning)` (`$warning-color`) | `#e0a40c` | Connecting state, warnings |
| `var(--error)` (`$error-color`) | `#de3b28` | Failed state, errors, destructive emphasis. Status colors are theme tokens: the SCSS variables point to them, so never pass them to Sass color functions (`darken`, `rgba($c, a)`): use `adjust-lightness()` / `with-alpha()` from the vendored Spectre or `color-mix()` |
| `var(--bg-app)`, `var(--bg-panel)`, `var(--bg-surface)`, `var(--bg-raised)` | per theme | Surfaces: app background → side panels → modals/console → menus/popups |
| `var(--text)`, `var(--text-muted)` | per theme | Text |
| `var(--border)`, `var(--border-subtle)`, `var(--separator)`, `var(--divider)` | per theme | Control borders, tab/list borders, editor/console separators, dividers |
| `var(--input-bg*)`, `var(--grid-*)`, `var(--table-*)`, `var(--diagram-*)`, ... | per theme | See the full list in the theme files |

Rules:
- **The accent is dynamic.** The connection folder color overrides `--primary-color` at runtime (see `changeAccentColor()` in [TheFooter.vue](src/renderer/components/TheFooter.vue)).
  For accent colors, always use `var(--primary-color*)`. Never use `$primary-color` or a hard-coded orange.
  Because of this, any accent color can appear: text on the accent must use `var(--primary-color-text)`, which `changeAccentColor()` computes from the WCAG contrast (light text unless it drops below 3:1).
- **The accent is not a theme token**: themes never set `--primary-color*` directly, the folder color always drives it. A theme can only change the **palette** the folders pick from and the default accent (`accent` section, slots in [folderColors.ts](src/common/themes/folderColors.ts)): folders store the default hex of a slot and `useThemesStore().resolveFolderColor()` returns the color of the active theme. Always show folder colors through it.
- Do not hard-code hex values in components. If a color depends on the theme, use a token. If no token fits, add it to **every** theme file
  (same name, same order) and use it in `_theme-rules.scss` or in the component. Tokens are a public contract for future custom themes: do not rename them.
- Theme tokens are defined on `#wrapper`, so they are visible only inside it (teleported modals target `#window-content`, which is inside).
- Status colors are for status only. Do not use them for decoration.
- The setting bar is dark in every built-in theme: its text uses `var(--settingbar-text)`, not `--text`. Context menus use `--context-*` and inherit their text color (no `text-light` on their icons).

### Data-type colors

Column types are colored consistently everywhere: grid cells, field lists, autocompletion, SQL highlight.

| Variable (theme token) | Default | Types |
|---|---|---|
| `$string-color` (`var(--type-string)`) | seagreen | char/varchar/text/json/uuid/... |
| `$number-color` (`var(--type-number)`) | cornflowerblue | int/decimal/float/... |
| `$date-color` (`var(--type-date)`) | coral | date/time/timestamp/... |
| `$bit-color` (`var(--type-bit)`) | lightskyblue | bit/boolean |
| `$blob-color` (`var(--type-blob)`) | darkorchid | blob/binary/bytea |
| `$array-color` (`var(--type-array)`) | yellowgreen | arrays |
| `$enum-color` (`var(--type-enum)`) | goldenrod | enum/set |
| `$unknown-color` (`var(--type-unknown)`) | gray | anything else |

Use the generated `.type-<typename>` classes from [_data-types.scss](src/renderer/scss/_data-types.scss). When a new engine adds a type, map it there and do not color it inline.
Key icons (PK/FK/unique/index) come from [_table-keys.scss](src/renderer/scss/_table-keys.scss). Engine logos come from [_db-icons.scss](src/renderer/scss/_db-icons.scss).

### Typography

- Use Spectre's default font stack and sizes. **Dense areas use `0.7rem`**: result grid cells and headers, menus, small selects.
- Headings inside panels and modals: `h6` / `h5` classes, not big headings. Modal headers are uppercase (global rule in `main.scss`).
- Monospace only for SQL/code (code editors, `code.sql`).
- Long names (tables, schemas, connections) must never wrap or overflow. Use `.cut-text` and put the full text in `title`.

### Spacing and sizing

- Spacing uses Spectre's utility scale (`m-1`/`p-1` = 0.2rem, `-2` = 0.4rem). `main.scss` adds `-3` (0.6rem) and `-4` (0.8rem). Prefer utilities over custom margins.
- Shape is tokenized in [themes/_shape-tokens.scss](src/renderer/scss/themes/_shape-tokens.scss), so themes can change it:
  - corners: `$border-radius` (= `var(--radius)`, 0.3rem); small elements use `calc(var(--radius) / 2)`; setting-bar tiles use `var(--radius-lg)`. `50%` only for real circles. Do not invent other radii;
  - lines: `var(--border-width)` for borders and separators, `var(--border-width-lg)` for indicators and selected outlines, `var(--grid-border-width)` in the results grid;
  - `var(--focus-ring-width)`, `var(--focus-ring-color)`, `var(--scrollbar-size)`.
  `$border-width` and `$border-width-lg` point to these tokens too: in SCSS do math on them only inside `calc()`.
- Fixed layout sizes are variables: `$titlebar-height`, `$footer-height`, `$settingbar-width`, `$explorebar-width`, `$excluding-size`. Use them instead of repeating the numbers.
- Layout is flexbox. There are no responsive breakpoints: the window is a desktop app and panels resize. Make content scroll, never squash it.

### Iconography

- Use [BaseIcon.vue](src/renderer/components/BaseIcon.vue) with the **Antares icon set** ([src/renderer/libs/icons](src/renderer/libs/icons)).
  Do not add icon libraries, raw SVG files or icon fonts. `type="custom"` is reserved for user-uploaded connection icons.
  Outside Vue (e.g. CodeMirror panels) use `createIconElement()` from the same module.
- **Names**: `icon-name="table"` is a glyph ([glyphs.ts](src/renderer/libs/icons/glyphs.ts)); `table+cog` adds a **badge** in
  the bottom-right corner ([badges.ts](src/renderer/libs/icons/badges.ts)), and the glyph is cut out along the badge outline;
  `table+off` crosses the glyph out; `brand:docker` is a brand logo ([brands.ts](src/renderer/libs/icons/brands.ts), the only
  icons not drawn in the Antares style). One badge per icon.
- **Badges have one meaning each**: `plus` new, `minus` remove, `x` delete permanently, `check` checked/constraint, `ban` blocked,
  `cog` properties/settings, `eye` view, `pencil` edit, `arrow` reference/move/go to, `up` export, `down` import, `clock` scheduled, temporary,
  `sync` refresh/replace, `play` run, `alert` warning, `search` search, `heart` favorite, `lock` protected, `code` code/SQL, `bolt` trigger, `spark` AI agent (`chat+spark` is the AI icon).
  Prefer a glyph + badge to a new glyph; draw a new glyph only for a new object or action.
- **Style** of a new glyph: 24×24 grid, content inside 2–22, stroke 2.25 with round caps and joins
  (rendered with `stroke: currentColor`). The duotone tint goes on the one area that identifies the object: class `f`
  (or `t` for a tinted area already outlined by a stroke); class `d` is a small solid detail. Keep the bottom-right corner free
  of essential details, a badge may cover it. `npm run test:unit` checks that every `icon-name` used in the renderer exists.
- **Color** comes from `color` (e.g. the `key-*` classes of the column keys); `--icon-badge-color` gives the badge its own color.
- The web theme editor (antares-website, `/theme-editor`) draws the same icons from a generated copy: after changing the set,
  run `node scripts/iconKit.js ../antares-website/libs/themeEditor/icons.json` and commit it in that repo.
- Standard sizes:

  | Size | Where |
  |---|---|
  | `16` | Inline in dense lists/trees |
  | `18` | Context menu items, info labels in toolbars, form addons |
  | `24` | Toolbar buttons (Save, Clear, Run, ...) |
  | `36`–`48` | Empty states, the large icons of the setting bar |

- **Vertical alignment of icons.** `BaseIcon` renders an inline SVG: left alone it sits on the text baseline and looks too high,
  and in a plain `d-flex` row it is aligned to the top (`align-items` defaults to `stretch`, which an SVG with a fixed size ignores). Rules:
  - the element that holds icon + text (button, menu item, label, toolbar info) gets `p-vcentered` (flex + `align-items: center`),
    **not** a bare `d-flex`;
  - put the text in a `<span>` (a sibling element, not a loose text node) and give the icon only `class="mr-1"` (`ml-1` when it follows the text);
  - never nudge icons with `mt-1`, `pt-1`, `top` or line-height tweaks: they only fit one font size and break with the interface text size setting.
    The existing `mt-1` icons are legacy: fix them to `p-vcentered` when you touch that markup;
  - icon-only buttons: `p-vcentered` plus `justify-content: center` when the button is wider than the icon, and a `title`;
  - wrappers of buttons or button groups (`.dropdown`, `.btn-group` inside a toolbar) must be `p-vcentered` too: a block wrapper around an
    `inline-flex` group adds a text line box (taller by the descender), so the group sits higher than the other toolbar buttons;
  - check the result in a screenshot at 100% and at a larger interface text size.
- Reuse the same icon for the same concept everywhere: `save` save, `eraser` clear changes, `copy` copy, `database` schema,
  `file+up` export results, `database+up` / `database+down` export/import a schema, `history` history. A database element
  uses its own glyph with a badge: `table+plus` new table, `view+pencil` edit view (menu and tab), `trigger-function+minus` delete trigger, and so on.
  Search the components for the concept before picking a new icon.

### Motion

- Use the named transitions in [_transitions.scss](src/renderer/scss/_transitions.scss): `fade`, `fade-slide-down`, `slide-fade`, `jump-down`, ...
  Add a new one there only if none fits.
- Keep motion short (0.15–0.3s), ease-based and non-blocking. Spinners: Spectre `.loading` (recolored to the accent) or `.rotate` on an icon.
- The modal overlay blur can be disabled by the user (`#wrapper.no-blur`). Do not add other blur effects that ignore this setting.

### Themes

- The root `#wrapper` gets `theme-dark` or `theme-light` from the **appearance** of the active theme ([App.vue](src/renderer/App.vue)), plus the theme tokens as inline CSS variables. Use the appearance (`useThemesStore().appearance`) for dark/light assets such as logos, never the theme id.
- Each theme carries its code editor colors: there is no separate editor theme. Its syntax colors are also exposed as `--syntax-<token>` (used by the `.sql-hl-*` classes), so SQL looks the same in the editor, the console and the history.
- Installed themes can only use the tokens: when a component needs a new color, add a token (see Color) instead of styling `.theme-dark` / `.theme-light`.
- **Every UI change must be checked in both themes.** Most visual regressions are "looks fine in dark, unreadable in light".

## App layout

```
┌──────────────────────────────────────────────────────────────┐
│ TheTitleBar ($titlebar-height)                               │
├────┬───────────────┬─────────────────────────────────────────┤
│Set-│ Workspace     │ Workspace tabs (.tab + .tab-item)       │
│ting│ ExploreBar    ├─────────────────────────────────────────┤
│Bar │ ($explorebar- │ .workspace-query-runner-footer (toolbar)│
│    │  width,       ├─────────────────────────────────────────┤
│    │  resizable)   │ Tab content (forms / grid / editor)     │
├────┴───────────────┴─────────────────────────────────────────┤
│ TheFooter ($footer-height): version, schema, console toggle  │
└──────────────────────────────────────────────────────────────┘
```

- A new tab type follows the existing `WorkspaceTab*` pattern: a root `workspace-query-tab column col-12 columns col-gapless` shown with `v-show="isSelected"`, then a toolbar, then the content.
- The **tab toolbar** (`.workspace-query-runner-footer`) has two sides:
  - left, `.workspace-query-buttons`: primary action first (`btn btn-primary btn-sm`), then secondary actions (`btn btn-link btn-sm` / `btn btn-dark btn-sm`), each with a 24px icon and a short label;
  - right, `.workspace-query-info`: read-only context (row count, duration) with 18px icons and a `title` tooltip. Not the schema: the footer shows the one of the tab in use (`footerSchema()`), except for a comparison, that has two; query tabs also have a select to choose it.
- Property/edit tabs (`WorkspaceTabProps*`, `WorkspaceTabNew*`) use the same toolbar, with Save + Clear (and Add/Delete where it makes sense), and a `container > columns > column col-auto` form.

### Where actions live

Antares has **no application menu** (File, Edit, View, ...) and no deep menu trees, by design. Each action lives where its user needs it:

- actions on an object go in that object's **context menu** (connections, explorer tree nodes, tabs, grid cells and headers: the `*Context.vue` components on `BaseContextMenu`);
- actions on the current tab go in the **tab toolbar**;
- app-level destinations (connections, settings) go in the **setting bar**, with a tooltip on every icon;
- every action with a name can also be reached by typing it in the **command palette** ([TheCommandPalette.vue](src/renderer/components/TheCommandPalette.vue)), and frequent ones get a **shortcut** ([shortcuts.ts](src/common/shortcuts.ts)).

A new feature is added in one of these places, not in a new global menu. If an action seems to need a menu of its own, it usually belongs in a context menu or in the command palette.

## Components and patterns

### Buttons

| Class | Meaning |
|---|---|
| `btn btn-primary` | The single main action of a view or modal (Save, Confirm, Run). Only **one** per area. |
| `btn btn-error` | The confirm button of a dialog that deletes something, instead of `btn-primary` (`destructive` prop of `BaseConfirmModal`) |
| `btn btn-dark` | Neutral secondary actions in toolbars |
| `btn btn-link` | Low-emphasis actions (Cancel, Clear, Remove row) |
| `btn btn-clear` | Close "×" in modal headers, tabs and chips |
| `btn-sm` | Inside toolbars and dense areas |

- Add `.loading` while an async action runs and set `:disabled` when it cannot run. A "Save" button is disabled until something changed.
- Icon-only buttons must have a `title` (or `tooltip` + `data-tooltip`) with an i18n string.
- Toolbars of the tabs use [BaseToolbar.vue](src/renderer/components/BaseToolbar.vue), which measures its content: when the room ends **every** button hides its text (icon first, text in a `<span>`; the text stays for screen readers, so the button needs a `title`), and only if that is not enough the secondary actions, wrapped in [BaseToolbarOverflow.vue](src/renderer/components/BaseToolbarOverflow.vue), go into a "⋯" menu. The results bar takes two rows instead. No fixed widths (`@container`, `@media`) for this.

### Forms

- Use Spectre markup: `form-group` → `form-label` + `form-input`. Horizontal forms use `form-horizontal` with `col-*` label/input pairs (see the settings and connection panels).
- Selects use [BaseSelect.vue](src/renderer/components/BaseSelect.vue) with `class="form-select"` (`small-select` in grids), not a native `<select>`.
  Foreign-key and faker pickers have their own components (`ForeignKeySelect`, `FakerSelect`).
- Focus is always visible: the accent border plus the focus ring (`--focus-ring-width`, `--focus-ring-color`). Do not remove outlines without a replacement (`.no-outline` is for grid cells only).
- Engine-specific fields appear only behind a `workspace.customizations.<flag>` check, never `client === '...'` (see AGENTS.md).

### Modals

- Generic confirm/edit dialogs extend [BaseConfirmModal.vue](src/renderer/components/BaseConfirmModal.vue). Do not write a new modal shell.
  - Slots: `header` (title, with an icon), `body`. The footer is Confirm (`btn-primary`) + Cancel (`btn-link`). Override labels with `confirm-text`/`cancel-text`.
  - Sizes: `small` (default), `400`, `medium`, `large`, `resize`.
  - It already handles teleport to `#window-content`, the focus trap, Escape and the overlay click. Custom modals must provide the same behaviour (`useFocusTrap`, Escape closes, `Teleport to="#window-content"`).
- Destructive confirmations name the object being deleted and use the confirm button text that describes the action (e.g. "Delete"), not just "Confirm". They set `destructive` (red button) and, when what is lost is in the database, `irreversible` (adds the line "This can't be undone."). Dialogs that delete nothing (save, export, discard changes) stay `btn-primary`.
- File names: `Modal<Name>.vue`, or `<ParentComponent>Modal.vue` when tied to one tab.

### Context menus

- Use [BaseContextMenu.vue](src/renderer/components/BaseContextMenu.vue). It positions itself and flips near window edges.
- Each item: `div.context-element` → `span.d-flex` → `BaseIcon` (`:size="18"`, `class="mt-1 mr-1"`: the menu renders it at 16px, centered on its 14px label) + label. Nested menus use `.context-submenu`.
- Order: open/edit actions → copy/export → structural actions → destructive actions last (delete/drop/truncate/kill).
- Groups are divided by `div.context-separator` (`role="separator"`), shown only between groups that have visible items. Destructive items get `.is-danger` (error color) and always follow a separator.
- Hide items the engine does not support (customizations flag). Do not show them disabled.

### Empty, loading and error states

- Empty: Spectre `.empty` with `.empty-icon` (BaseIcon 48px) + `.empty-title h5` (+ optional `.empty-action`). See `ModalHistory`, `WorkspaceEmptyState`, `WorkspaceTab*EmptyState`.
- Loading a whole panel: [BaseLoader.vue](src/renderer/components/BaseLoader.vue). Loading an action: `.loading` on its button.
- Errors from IPC calls go to the notification board: `useNotificationsStore().addNotification({ status: 'error', message })`.
  Do not use `alert()`, inline red text for server errors, or console-only failures. Use `status: 'success'` sparingly, for actions with no other visible result.
- Copies: `copyText()` / `copyItem()` ([copyText.ts](src/renderer/libs/copyText.ts)), never `navigator.clipboard` directly. They notify by themselves.

### Tabs

- Spectre `.tab` / `.tab-item`. The active state is the 2px accent underline animated by `main.scss`. Do not add other active styles.
- A temporary tab (a single click in the explorer; the next element opened replaces it) has `.is-temp`: a dashed underline, muted when the tab is not active, plus the italic name. The tooltip says what it means and the context menu has "Keep open".
- Closable tabs have a `btn btn-clear` and support middle-click close where the workspace tabs already do.

### Side lists

A list on the left that picks what the rest of the view shows (settings sections, indexes, foreign keys and checks of a table) uses `.side-item` on each item (`main.scss`): dimmed until hovered, a soft background on hover and on the selected item, and an accent bar on the left of the selected one (`.active` or `.selected-element`). The list is separated from the content by a `var(--border-subtle)` line that runs the whole height of the dialog: in a `BaseConfirmModal` put the list in the `sidebar` slot (toolbar on top, the list in a `.modal-sidebar-list` that scrolls) and the form in `body`; the footer then sits on the right only.

- In a dialog with a sidebar the form on the right is narrow: put each label above its field (plain `form-group` > `form-label` + control, no `form-horizontal`), so long translations never wrap or overlap the inputs. Wide editors (users management) keep labels on the left.
- Keep the items compact: 18px icons centered with the text (`p-vcentered` or `tile-centered`, no `mt-*`), one line, or two with the details in `.tile-subtitle`.
- Sections of a view are a vertical tab list (`v-tablist` with `aria-orientation="vertical"`, as in `ModalSettings.vue`); lists of objects to edit are listboxes (`v-listbox`).
- Don't use horizontal tabs when the sections don't fit in one line in every language: switch to a side list.

### Result grid and data display

- Results use `.workspace-query-results .table` with `.th`/`.td` divs, virtualized with [BaseVirtualScroll.vue](src/renderer/components/BaseVirtualScroll.vue). Never render unbounded row lists without virtualization.
- Column widths come from the titles and the loaded rows, never from the rendered ones ([useColumnWidths.ts](src/renderer/composables/useColumnWidths.ts)): they don't change while scrolling. The border of a column ([BaseColumnResizer.vue](src/renderer/components/BaseColumnResizer.vue)) resizes it (drag) or fits it to its content (double click, or *Fit width to content* in the menu of the title). Tables that render all their rows (structure editors) use it with [useRenderedColumnWidths.ts](src/renderer/composables/useRenderedColumnWidths.ts).
- Cells: `0.7rem`, ellipsis, the value colored by data type, `NULL` shown distinctly.
- A few rows to read in a dialog (previews, summaries) use [BaseDataTable.vue](src/renderer/components/BaseDataTable.vue): the look of the results, with the same settings (colors by data type, numbers alignment). Never style another table for data.
- Editing happens in place. Pending changes are highlighted until saved or cleared: the changed cells are saved together from a bar under the grid (setting *Confirm data changes*). An action that reads the rows again goes through `guardEdits()` first.

### Status indicators

Connection state uses the badge classes `badge-connected` (success), `badge-connecting` (warning, pulsing) and `badge-failed` (error). Reuse them for any similar state dot.

### Layering (z-index)

Use the existing levels instead of a new number: `1–2` sticky grid headers / local stacking, `9–10` panels and resizers, `99` floating editors, `400` context menus, `401` select dropdowns, `999+` modals/notifications, `1000` the cut/copy/paste menu of fields (`InputContextMenu`, also opened inside dialogs).
If you need a new layer, check these first.

## Interaction and accessibility

- **Keyboard first.** Every frequent action should have a shortcut registered in [src/common/shortcuts.ts](src/common/shortcuts.ts) (shown in *Settings → Shortcuts*). Escape closes the topmost modal/menu, Enter confirms simple modals, and F5 refreshes.
- Text selection is off globally (`body { user-select: none }`). Turn it back on only where users need to copy text (editors, inputs, cells being edited).
- Use `title` for truncated text and icon-only controls, and `c-hand` / `c-help` for the cursor where it helps.
- Do not rely on color alone: status dots have a tooltip, and changed rows also change their style.

### Accessible components

Everything must work with the keyboard alone and make sense to a screen reader. AGENTS.md (*Accessibility*) lists the building blocks to use (`v-button`, `v-tablist`, `useFocusTrap`, `useTreeNavigation`, dropdowns, form labels, F6 regions). These rules say how to use them.

**Mouse users must see no difference.** Keyboard and screen reader support only adds things: no new focus rings after a click, no focus jumping after a click, no layout changes.

- **Focus styles.** Do not style `:focus` / `:focus-visible` in components. The global rule in `main.scss` draws the keyboard ring on every focusable element. It is gated on `<html data-input-modality>` ([inputModality.ts](src/renderer/libs/a11y/inputModality.ts)), so a mouse click never shows it.
  - If a new element needs its own focus style (e.g. it is in the rule's exclusion list), gate it the same way: `:root:not([data-input-modality="pointer"]) …`.
  - When the focused control is visually hidden (a native input behind a custom control), draw the ring on the visible wrapper: `:root:not([data-input-modality="pointer"]) .wrapper:has(input:focus-visible)`.
- **Moving the focus from code** (after a connection, after closing an inline editor or a dialog) only when `isKeyboardModality()`, unless mouse users already get the same move today. Text fields show their focus style on click too, so focusing one after a click is a visible change.
- **Hiding native controls.** Never use `display: none` / `visibility: hidden` on a native control that is the only way to do something (file inputs, checkboxes behind a switch). Use `.text-assistive`: invisible but still focusable and announced.
- **Every mouse handler needs a keyboard path:**
  - `@click` on a non-native element → `v-button` (or a real `<button>`);
  - `@dblclick` to edit or open → Enter (plus F2 to edit) on the focused element. Escape cancels, and the focus goes back to the element;
  - `@mousedown` to select → arrows or Space;
  - drag and drop → a context menu entry or a shortcut;
  - controls shown only on `:hover` → also on `:focus-within`.
- **One tab stop per widget.** A group of similar items (tabs, tree nodes, menu items, a list or a palette to choose from) is one tab stop with arrow keys inside (roving `tabindex`). Do not make each item a separate tab stop.
- **Roles for choices:**
  - mutually exclusive pickers (themes, icons, colors) are radio groups: `role="radiogroup"` > `role="radio"` + `aria-checked`, and the arrows also select;
  - selectable side lists (indexes, foreign keys, parameters) are listboxes: `role="listbox"` > `role="option"` + `aria-selected`;
  - custom selects follow the ARIA combobox pattern (`aria-expanded`, `aria-controls`, `aria-activedescendant`, `listbox`/`option`).
- **States go in ARIA, not only in CSS classes:** `aria-pressed` (toggle buttons), `aria-current` (the active item of a navigation), `aria-selected`, `aria-checked`, `aria-expanded` (dropdown toggles, tree folders, comboboxes), `aria-disabled`.
- **Names:**
  - icon-only controls get an i18n name (the `v-button` value or `aria-label`). `title` is only a tooltip;
  - names must be unique in their area ("Save options", not two "Options");
  - decorative glyphs inside a name (the "✕" of a tab) get `aria-hidden="true"`;
  - controls inside table cells get the column name.
- **No interactive elements inside `role="button"` / `option` / `tab`.** Their children are flattened for screen readers. Give the container another role, or expose the inner action as a key (e.g. Delete) declared with `aria-keyshortcuts`.
- **Tables:** tabular data uses `grid` (navigable cells) or `table` + `row` + `columnheader` + `cell`/`gridcell`, never bare `div`s.
- **Announcements:**
  - results that appear away from the focus (query finished, rows, connection state) go to a **persistent** `aria-live="polite"` `.text-assistive` element whose text changes, as `WorkspaceTabQueryTable` does for cells. A freshly inserted `role="status"` node is often not announced;
  - errors use `role="alert"` (the notification board already does).
- **Verify** in the running app (`.claude/skills/run-app`):
  - walk the new UI with Tab, Shift+Tab, F6 and the arrows;
  - check role and name in the accessibility tree;
  - click it with the mouse and check that no new ring appears.

## Text and i18n

- All visible strings go through `t('...')`. Add keys to [en-US.ts](src/renderer/i18n/en-US.ts) first and reuse existing keys (`general.save`, `general.cancel`, `general.confirm`, `general.clear`, ...) before creating new ones.
- Tone: short, neutral, sentence case. Labels use nouns or verbs ("Save", "Export table"), not full sentences. Database objects keep the server's own casing.
- Do not concatenate translated fragments. Use i18n interpolation so word order can change per locale. Leave room for longer languages (German, Russian): never fix a button width to fit English.

## Checklist for UI changes

- [ ] Reuses an existing pattern/component (toolbar, BaseConfirmModal, BaseContextMenu, BaseSelect, BaseIcon, empty state).
- [ ] Accent colors use `var(--primary-color*)`. There are no hard-coded colors in components. Theme colors are in **both** theme files.
- [ ] Checked in dark **and** light theme, and with a non-default (light) folder accent color.
- [ ] Icons come from the Antares icon set, with a standard size, badges with their fixed meaning and the same concept→icon mapping used elsewhere.
- [ ] Strings are in `en-US.ts`. Icon-only controls have a title.
- [ ] Engine-specific UI is gated by a `customizations` flag.
- [ ] Long names truncate with a tooltip, and big lists are virtualized.
- [ ] Keyboard: Escape/Enter behave, and a shortcut is added if the action is frequent.
- [ ] Accessibility (see *Accessible components*): every mouse action has a keyboard path, roles/names/states are exposed, and a mouse click shows no new focus ring.
- [ ] `npm run lint` passes (eslint + stylelint).
- [ ] Verified in the running app (`.claude/skills/run-app`), with a screenshot for visual changes.
- [ ] UX check done (`.claude/skills/ux-check`): real data, repeated use, defaults, space, placement.
