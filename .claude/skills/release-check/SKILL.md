---
name: release-check
description: Pre-release check of Antares (beta or stable) - automated tests, upgrade of real user profiles from the last published stable and beta to the current HEAD, per-engine e2e on the packaged app, and an exploratory pass on what changed. Use before a release, or when asked whether develop is ready to ship or whether users would lose data after updating.
---

The goal: **users must not lose data when they update**, and the main flows must work in the **packaged** app
(where SQLite native builds and worker threads broke in the past). Minor issues are acceptable (hotfix later);
data loss and broken core flows are not.
The check runs on HEAD, often with commits newer than the last beta: the "new version" is always a local build.

Rules: never touch the user's real profile or installed Antares (everything uses temp `--user-data-dir`), never
publish, tag, commit or run `npm run release`. Report in the user's language.

## 1. What is being released

```bash
git describe --tags --abbrev=0                 # last tag
git log <tag>..HEAD --oneline                  # what changed since
```

Read the unreleased part of `CHANGELOG.md` too. Keep the list: step 4 walks through it.

**Storage changes** (the data-loss risk): look for new migrations or store changes since the last **stable** tag
and the last tag:

```bash
git diff <tag>..HEAD -- src/renderer/stores src/renderer/libs src/main src/common | grep -nE "^\+.*(migrat|\.delete\(|clearInvalidConfig|new Store\(|localStorage)"
```

Every migration or change of a persisted format must have a case in `tests/release/upgrade.spec.ts`
(see the show_table_size and editor theme tests). Missing → report it as a gap and offer to add the case.

**Translations**: `npm run translation:check -- all`, and the English texts changed since the last tag. This check
doesn't commit, so report what is missing and offer the `translate-new-texts` skill, to run before the release.

## 2. Prerequisites

- Docker running, then `npm run test:db:up` (waits until healthy).
- `gh` logged in (downloads the previous portable builds into `build/previous/`, cached).
- Windows for the upgrade part (portable builds); elsewhere it is skipped, the e2e part still runs.

## 3. Automated tests

```bash
npm test                      # unit
npm run test:integration      # docker DBs
npm run test:release          # build (test:packaged) + previous versions + tests/release
```

`test:release-dry` reruns tests/release on the existing build. Redirect long output to a file and read the tail.

Classify every failure before going on:

- **Regression**: a real bug → note it with the failing test and evidence (`systematic-debugging` to find the cause).
- **Known**: `test.fail()` with an issue link → listed as known, not blocking. A `test.fail()` that now passes means
  the bug was fixed: report it so the marker gets removed.
- **Environment/flaky**: rerun once; if it passes, mention it.

Any failure in `upgrade.spec.ts` is **blocking**: never classify it as known.

**Skipped upgrade tests** are not a pass. They skip when the previous release lacks a feature (detected from its
stores, e.g. no global "show table size" in a version that already has it per connection). List every skipped test of
`upgrade.spec.ts` with its reason and check it against that version's changelog: a skip because a store action was
renamed hides an unchecked migration. Report them under "not verified" unless the feature really doesn't exist there.
Upgraded profiles stay in `%TEMP%/antares-release/<variant>/profile` (with `snapshot.json`, what the old version had).

## 4. Exploratory pass

Use the **run-app** skill. appDriver runs the compiled `dist/` with the development Electron, not the packaged exe:
the same code, but packaging problems (asar paths, native modules, workers) are covered only by the automated
packaged tests of step 3. To look at the packaged app itself, start `build/win-unpacked/Antares.exe` with
`--user-data-dir=<temp dir> --remote-debugging-port=9339` and the appDriver commands work on it (except `start`/`stop`).

- Every feature and fix from step 1, one by one: does it work, does it look right?
- Screenshots (and **Read every PNG**): start screen, a connected workspace, query results, settings, light and
  dark theme.
- Keyboard: `walk` and `ax-audit` on the areas the release touched.
- The upgraded profile, as a user would see it: start appDriver with `ANTARES_DRIVER_DIR` pointing to a copy of
  `%TEMP%/antares-release/stable-editor-theme` (its `profile` folder is the driver's profile), look at connections,
  folder, theme, restored tabs. Expected after an upgrade: the changelog modal, and the "unknown SSH server" prompt
  once per SSH connection (known hosts are new in 0.7.36).

## 5. Report

In chat:

- **Verdict**: `releasable` / `releasable with known issues (hotfix later)` / `blocked` (any upgrade failure or
  broken core flow = blocked).
- Issues found, with severity and evidence (test name, screenshot path, steps).
- Storage changes without an upgrade case (step 1).
- Texts still to translate (step 1).
- What was not verified (e.g. upgrade skipped off Windows, engines not running).
