/**
 * electron-builder `beforePack` hook: npm installs the DuckDB library (@duckdb/node-bindings-<platform>-<arch>) only
 * for the machine that runs it, while some packages are built for another architecture (Linux and macOS arm64 + x64).
 * Downloads the missing one, at the version and with the hash of package-lock.json, into node_modules.
 * The libraries of the other targets are left out by `build.files` in package.json.
 */
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

const { Arch } = require('electron-builder');

const root = path.join(__dirname, '..');

async function installBindings (platform, arch) {
   const name = `node_modules/@duckdb/node-bindings-${platform}-${arch}`;
   const folder = path.join(root, name);
   const locked = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages[name];
   if (!locked) throw new Error(`${name} is not in package-lock.json: DuckDB has no library for ${platform} ${arch}`);

   const manifest = path.join(folder, 'package.json');
   if (fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest, 'utf8')).version === locked.version) return;

   console.log(`  • downloading DuckDB ${locked.version} for ${platform} ${arch}`);
   const response = await fetch(locked.resolved);
   if (!response.ok) throw new Error(`${locked.resolved}: ${response.status} ${response.statusText}`);

   const archive = Buffer.from(await response.arrayBuffer());
   const hash = `sha512-${createHash('sha512').update(archive).digest('base64')}`;
   if (hash !== locked.integrity) throw new Error(`${locked.resolved}: the hash is not the one of package-lock.json`);

   fs.rmSync(folder, { recursive: true, force: true });
   fs.mkdirSync(folder, { recursive: true });
   // From the standard input: GNU tar (Git for Windows) reads C: in a path as the name of a host
   execFileSync('tar', ['-xzf', '-', '--strip-components=1'], { cwd: folder, input: archive });
}

exports.default = ({ electronPlatformName, arch }) => installBindings(electronPlatformName, Arch[arch]);
