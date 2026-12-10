import { execFile } from 'child_process';
import { AiAgentConfig } from 'common/interfaces/ai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { AiError } from '../AiError';

/*
 * Inside the Flatpak sandbox the user's agent CLIs (and the Node that runs them) are not
 * visible: agents are started on the host with `flatpak-spawn --host`, which needs the
 * `--talk-name=org.freedesktop.Flatpak` permission in the manifest.
 */

const PROBE_TIMEOUT_MS = 15000;
const MARK = '__ANTARES_HOST_ENV__';
const FALLBACK_PATH = '/usr/local/bin:/usr/bin:/bin';

export const isFlatpak = (env: NodeJS.ProcessEnv = process.env) =>
   !!env.FLATPAK_ID || fs.existsSync('/.flatpak-info');

/**
 * Parent of the agents' working folders, private to the user:
 * - Linux: the user's cache. /tmp is shared by every user (another one could create the folder first)
 *   and, inside Flatpak, the sandbox /tmp does not exist on the host where agents run
 * - Windows and macOS: the temp folder, which is already per user
 */
export const agentTmpRoot = (env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) =>
   isFlatpak(env) || platform === 'linux'
      ? path.join(env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'antares-ai')
      : path.join(os.tmpdir(), 'antares-ai');

const run = (file: string, args: string[]) => new Promise<{ stdout: string; error: Error | null }>(resolve => {
   execFile(file, args, { timeout: PROBE_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      resolve({ stdout: String(stdout ?? ''), error });
   });
});

/** Value of PATH in the output of `env` between two markers (rc files may print anything around it) */
export function parseHostPath (output: string): string | null {
   const start = output.indexOf(MARK);
   const end = output.lastIndexOf(MARK);
   if (start === -1 || end <= start) return null;
   const line = output.slice(start + MARK.length, end).split('\n').find(l => l.startsWith('PATH='));
   return line ? line.slice(5).trim() : null;
}

/**
 * PATH of the user's interactive login shell on the host: agents are often installed
 * with nvm, npm prefixes or ~/.local/bin, which only the shell rc files add to PATH.
 */
async function hostPath (): Promise<string> {
   // The command string is valid in sh, bash, zsh and fish
   const script = `s=$(getent passwd "$(id -un)" | cut -d: -f7); exec "\${s:-/bin/sh}" -ilc 'echo ${MARK}; /usr/bin/env; echo ${MARK}' </dev/null`;
   const { stdout, error } = await run('flatpak-spawn', ['--host', 'sh', '-c', script]);
   const parsed = parseHostPath(stdout);
   if (parsed) return parsed;

   if (error && !stdout) {
      throw new AiError(
         'agent-not-found',
         `Cannot start programs on the host from the Flatpak sandbox (permission --talk-name=org.freedesktop.Flatpak): ${error.message}`
      );
   }
   return FALLBACK_PATH;
}

/** Arguments of `flatpak-spawn` that run the agent on the host with its environment */
export function flatpakSpawnArgs (config: AiAgentConfig, executable: string, pathValue: string): string[] {
   const envArgs = Object.entries({ PATH: pathValue, ...config.env })
      .map(([key, value]) => `--env=${key}=${value}`);
   // --watch-bus: the agent is killed when Antares (and flatpak-spawn) goes away
   return ['--host', '--watch-bus', ...envArgs, executable, ...config.args];
}

/** Rewrites an agent config so that it starts on the host through flatpak-spawn */
export async function hostAgentConfig (config: AiAgentConfig): Promise<AiAgentConfig> {
   const pathValue = await hostPath();
   const { stdout } = await run('flatpak-spawn', ['--host', `--env=PATH=${pathValue}`, 'sh', '-c', 'command -v "$1"', 'sh', config.command]);
   const executable = stdout.trim().split('\n').pop();
   if (!executable)
      throw new AiError('agent-not-found', `Agent command not found on the host: ${config.command}`);

   return { ...config, command: 'flatpak-spawn', args: flatpakSpawnArgs(config, executable, pathValue), env: {} };
}
