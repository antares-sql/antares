/**
 * Previous releases for the upgrade check (tests/release): the latest published stable and the latest published
 * prerelease, the versions users actually have installed, regardless of the version in package.json.
 *
 * Downloads their portable Windows build once into build/previous/<version>/ and writes
 * build/previous/previous.json: { stable: { version, exe } | null, beta: { version, exe } | null }.
 * Off Windows there is no portable build: the file lists the versions with `exe: null` and the upgrade tests skip.
 *
 * Usage: node scripts/releaseCheck/previousVersions.js   (needs the GitHub CLI `gh`, logged in)
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const CACHE = path.join(ROOT, 'build', 'previous');

/** Parses `x.y.z` or `x.y.z-beta.n` (leading `v` allowed); null for anything else */
function parseVersion (tag) {
   const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.(\d+))?$/.exec(tag);
   if (!match) return null;
   const [, major, minor, patch, pre] = match;
   return { major: +major, minor: +minor, patch: +patch, pre: pre === undefined ? null : +pre };
}

/** Semver order: a prerelease comes before the stable of the same x.y.z */
function compareVersions (a, b) {
   const va = parseVersion(a);
   const vb = parseVersion(b);
   for (const key of ['major', 'minor', 'patch'])
      if (va[key] !== vb[key]) return va[key] - vb[key];

   if (va.pre === vb.pre) return 0;
   if (va.pre === null) return 1;
   if (vb.pre === null) return -1;
   return va.pre - vb.pre;
}

/**
 * @param {{ tagName: string; isPrerelease: boolean; isDraft: boolean }[]} releases as listed by `gh release list --json`
 * @returns {{ stable: string | null; beta: string | null }}
 */
function pickPrevious (releases) {
   const published = releases
      .filter(release => !release.isDraft && parseVersion(release.tagName))
      .map(release => ({ version: release.tagName.replace(/^v/, ''), isPrerelease: release.isPrerelease }));
   const latest = list => list.map(r => r.version).sort(compareVersions).pop() ?? null;

   const stable = latest(published.filter(r => !r.isPrerelease));
   let beta = latest(published.filter(r => r.isPrerelease));
   if (beta && stable && compareVersions(beta, stable) < 0) beta = null;

   return { stable, beta };
}

function gh (args) {
   return execFileSync('gh', args, { cwd: ROOT, encoding: 'utf-8' });
}

/** Path of the portable build of a version, downloaded from the GitHub release if not cached yet */
function ensurePortable (version) {
   const dir = path.join(CACHE, version);
   const exe = path.join(dir, `Antares-${version}-portable.exe`);
   if (!fs.existsSync(exe)) {
      fs.mkdirSync(dir, { recursive: true });
      console.log(`Downloading Antares ${version} portable...`);
      gh(['release', 'download', `v${version}`, '-p', '*-portable.exe', '-D', dir, '--clobber']);
   }
   if (!fs.existsSync(exe)) throw new Error(`Portable build of ${version} not found in its release`);
   return exe;
}

function main () {
   const releases = JSON.parse(gh(['release', 'list', '--limit', '50', '--json', 'tagName,isPrerelease,isDraft,publishedAt']));
   const { stable, beta } = pickPrevious(releases);
   const entry = version => version
      ? { version, exe: process.platform === 'win32' ? ensurePortable(version) : null }
      : null;

   const result = { stable: entry(stable), beta: entry(beta) };
   if (!result.beta) console.warn('No prerelease newer than the latest stable: the beta upgrade round is skipped');

   fs.mkdirSync(CACHE, { recursive: true });
   fs.writeFileSync(path.join(CACHE, 'previous.json'), JSON.stringify(result, null, 2));
   console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) main();

module.exports = { pickPrevious, compareVersions };
