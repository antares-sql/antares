/**
 * Runs `docker compose` or `podman compose`, whichever is available, with the given arguments.
 * Usage: node scripts/compose.js -f docker/docker-compose.yml up -d --wait
 *
 * Docker is preferred when both are installed: ANTARES_CONTAINER_ENGINE=podman (or docker) chooses one.
 * Podman needs docker-compose as its compose provider, and its API socket (systemctl --user enable --now podman.socket).
 * In the terminal of a Flatpak app (e.g. VS Code) the engines of the host are used too.
 */
const fs = require('fs');
const { spawnSync } = require('child_process');

const ENGINES = ['docker', 'podman'];
/** Variables read by compose and its files: flatpak-spawn doesn't pass the environment to the host */
const COMPOSE_ENV = ['ANTARES_TEST_SSH_PORT', 'PODMAN_COMPOSE_WARNING_LOGS'];

// No notice about the external compose provider at every command
process.env.PODMAN_COMPOSE_WARNING_LOGS ??= 'false';

let command = null;

/** Command line that runs compose, as [program, ...args]: the first one that works */
function findCompose () {
   const requested = process.env.ANTARES_CONTAINER_ENGINE;
   if (requested && !ENGINES.includes(requested))
      throw new Error(`Unknown ANTARES_CONTAINER_ENGINE "${requested}" (available: ${ENGINES.join(', ')})`);

   const candidates = (requested ? [requested] : ENGINES).map(engine => [engine, 'compose']);
   if (fs.existsSync('/.flatpak-info')) {
      const env = COMPOSE_ENV.filter(key => process.env[key]).map(key => `--env=${key}=${process.env[key]}`);
      candidates.push(...candidates.map(candidate => ['flatpak-spawn', '--host', '--watch-bus', ...env, ...candidate]));
   }

   const found = candidates.find(([program, ...args]) => spawnSync(program, [...args, 'version'], { stdio: 'ignore' }).status === 0);
   if (!found)
      throw new Error(`${requested ? `"${requested} compose" doesn't work` : 'Neither "docker compose" nor "podman compose" works'}: see "Docker or Podman" in CONTRIBUTING.md`);
   return found;
}

/** Runs compose synchronously: same options and result as spawnSync */
function compose (args, options = {}) {
   command ??= findCompose();
   const [program, ...prefix] = command;
   return spawnSync(program, [...prefix, ...args], options);
}

module.exports = { compose };

if (require.main === module) {
   try {
      const { status, error } = compose(process.argv.slice(2), { stdio: 'inherit' });
      if (error) throw error;
      process.exitCode = status ?? 1;
   }
   catch (err) {
      console.error(err.message);
      process.exitCode = 1;
   }
}
