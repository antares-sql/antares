#!/usr/bin/env node
/**
 * Realigns the auto-update files with the Windows installer after it was signed outside electron-builder
 * (SignPath): signing changes the file, so the hash in latest.yml and the blockmap no longer match it
 * and electron-updater would refuse the update.
 *
 *   node scripts/updateSignedArtifacts.js [build folder, default "build"]
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');

async function main () {
   const buildDir = path.resolve(process.argv[2] || 'build');
   const manifestPath = path.join(buildDir, 'latest.yml');
   // CORE_SCHEMA keeps releaseDate a string
   const manifest = yaml.load(fs.readFileSync(manifestPath, 'utf8'), { schema: yaml.CORE_SCHEMA });

   for (const file of manifest.files) {
      const filePath = path.join(buildDir, file.url);
      const { size, sha512 } = await buildBlockMap(filePath, 'gzip', `${filePath}.blockmap`);

      file.size = size;
      file.sha512 = sha512;
      if (manifest.path === file.url)
         manifest.sha512 = sha512;

      console.log(`${file.url}: ${size} bytes, sha512 ${sha512}`);
   }

   fs.writeFileSync(manifestPath, yaml.dump(manifest, { lineWidth: -1 }));
}

main().catch(error => {
   console.error(error);
   process.exit(1);
});
