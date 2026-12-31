---
name: release-beta
description: Use when asked to release, publish or ship a new beta of Antares ("fai la beta", "rilascia una beta", "nuova beta"). Only on an explicit request, as it pushes a tag that starts the public build. Not for stable releases.
---

Moves `beta` to `develop`, bumps the version there, pushes branch and tag, brings the release commit back to
`develop`, then gives the release notes. Asking for the release is the go-ahead for the pushes below: no other
confirmation, unless a check fails. Report in the user's language.

`beta` never has commits of its own, so every merge is a fast-forward. When a command fails or a check gives
something else, stop, explain it and ask: never a merge commit, `--force`, `reset --hard`, `--no-verify` or a moved tag.

## 1. Checks

```bash
git status --short                                    # must be empty
git fetch origin --tags
git rev-list --left-right --count origin/develop...develop   # must be 0 0
git log --oneline develop..origin/beta                # must be empty
git log --oneline develop..origin/master              # must be empty, or the version would start from an old one
git log --oneline origin/beta..develop                # what is released: must not be empty
gh run list --workflow build-beta.yml --limit 3       # none in progress: the build checks out the branch beta, not the tag
```

- `develop` behind origin: `git pull --ff-only` on it. Ahead: show the commits and ask whether to push them first.
- `npm run translation:check -- all`: if a language misses some texts, use the `translate-new-texts` skill before
  anything else. Its commit puts `develop` ahead of origin: push it with the question of the point above.
- If `release-check` was not run on these commits, say it in one line and go on: whether to run it is the user's choice.

## 2. Release on beta

```bash
git checkout beta
git merge --ff-only origin/beta
git merge --ff-only develop
npm run release:beta      # version in package.json and lock, CHANGELOG.md, commit, tag; the commit hook runs the lint
```

If it fails after the bump (lint, commitlint), there is no commit and no tag, but the three files are changed:
`git restore --staged --worktree package.json package-lock.json CHANGELOG.md`, go back to `develop`, report the error.
The fix goes on `develop`, then start again.

Before pushing:

```bash
git show --stat --format='%h %s' HEAD    # chore(release): X.Y.Z-beta.N, only those three files
git tag --points-at HEAD                 # vX.Y.Z-beta.N, the same version
```

## 3. Push

Branch and tag together, only this tag (`--tags` would push every local one):

```bash
git push --atomic origin beta vX.Y.Z-beta.N
```

## 4. Back to develop

```bash
git checkout develop
git merge --ff-only beta
```

`develop` is now one commit ahead of origin: leave it there and say it, push it only if asked.

## 5. Release notes and report

Always write the notes of the new version with the `release-notes` skill, without being asked and without waiting for
the build.

```bash
gh run list --workflow build-beta.yml --limit 1 --json status,url,headBranch    # headBranch = the tag; may take a few seconds
```

The final message has:

1. the version, the number of commits released and the link of the build;
2. that the workflow runs all the tests, then builds for the three systems into a **draft** release: users get
   nothing until the user publishes it on GitHub. Never publish it or edit its text yourself;
3. the release notes, in one Markdown code block ready to paste, with the "to verify" list if there is one.

If the build fails: a transient error (network, registry) → `gh run rerun <id> --failed`, when the user agrees. An error
in the code → fix on `develop` and release the next beta, never the same tag again.
