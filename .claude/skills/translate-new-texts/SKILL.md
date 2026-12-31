---
name: translate-new-texts
description: Brings every language of Antares up to date with en-US.ts, translating the texts that are new or whose English meaning changed. Use before a beta or a stable release (release-beta and release-check call it), or when asked to update, complete or align the translations. For a translation sent by a contributor use handle-prs.
---

New texts go in `en-US.ts` first, and the other languages show them in English until someone translates them.
This fills the gap with automatic texts, and the settings tell the users of those languages
(`partiallyAutomaticLocales` in `src/renderer/i18n/supported-locales.ts`). Work on `develop`. Report in the user's language.

## 1. What to translate

```bash
npm run translation:check -- all                                      # missing texts, for each language
git diff <last tag> HEAD -- src/renderer/i18n/en-US.ts                # texts whose English changed
gh pr list --state open --search "translation in:title"               # contributions on their way
```

- **Missing**: all of them, in every language.
- **Changed in English**: only when the meaning changed (not a typo or the wording). The old translation is now wrong
  and no check finds it. If the text was written by a person (`git blame`), show the old and the new one in the report.
- An open PR for a language: leave that language to it, and tell the user.
- Nothing to do: say it in one line and stop.

## 2. Translate

- **From the English text, never from another translation**: "Saved" became "decimal" in six languages because it was
  translated from the Catalan "Desat". Short texts need their context: look for the key in the components.
- Never rewrite a text that is there, except the ones whose meaning changed.
- Same terms as the rest of the file: first look at how it calls table, view, row, tab, query, commit, rollback, save.
  A text that names a button uses the label of that button.
- Same `{placeholders}` and `{'@'}`, same number of `|` forms, in the same order (two forms: one, other; three: zero,
  one, other). For the languages with more plurals (Russian, Polish, Arabic...) prefer a neutral form, "Rows: {n}".
- Same position of the key as in `en-US.ts`.
- Edit by group and key (`group.key`), never by key alone: the same key (`none`, `saved`, `type`) is in more groups.

## 3. Check

```bash
npm run translation:check -- all                                      # nothing missing
npm run test:unit -- tests/unit/renderer/i18nMessages.spec.ts         # syntax and placeholders
git diff -- src/renderer/i18n                                         # read each text again next to the English one
```

Long texts in narrow places (buttons, tabs, table headers): look at them with `run-app` in German and Russian, and in
Arabic when the layout changed.

## 4. Commit and report

- A language with new automatic texts must be in `partiallyAutomaticLocales`. Not Italian: the user reviews it, so list
  its new texts in the report.
- One commit for all the languages: `feat(translation): translate the new texts`. No push.
- Report: how many texts, the languages left out and why, the texts of people that were changed, and what is less sure
  (Uzbek, Hebrew and Arabic have had no review).
