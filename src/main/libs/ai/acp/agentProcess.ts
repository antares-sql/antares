import { ChildProcess, execFile } from 'child_process';
import { AiAgentConfig } from 'common/interfaces/ai';
import crossSpawn = require('cross-spawn');
import * as fs from 'fs';
import * as path from 'path';
import { Readable, Writable } from 'stream';

import { restoreSystemOpenSslConfig } from '../../db/engines/duckdb/openSslConfig';
import { AiError } from '../AiError';

const STDERR_TAIL = 8192;
const KILL_GRACE_MS = 3000;

export interface AgentProcess {
   readonly pid: number;
   readonly stdin: Writable;
   readonly stdout: Readable;
   /** Last 8 KiB of stderr, for error messages */
   stderrTail (): string;
   onExit (cb: (code: number | null, signal: string | null) => void): void;
   /** Kills the whole process tree; resolves when the agent has exited */
   kill (): Promise<void>;
}

const isFile = (file: string) => {
   try {
      return fs.statSync(file).isFile();
   }
   catch (_) {
      return false;
   }
};

const envValue = (env: NodeJS.ProcessEnv, name: string) => {
   const key = Object.keys(env).find(k => k.toUpperCase() === name);
   return key ? env[key] : undefined;
};

/**
 * Full path of `command`: paths are checked as they are, bare names are looked up in PATH
 * (on Windows also with the PATHEXT extensions, since npm installs agents as `.cmd` shims).
 */
export function resolveExecutable (command: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string | null {
   const isWin = platform === 'win32';
   const exts = isWin
      ? ['', ...(envValue(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)]
      : [''];

   const withExt = (base: string) => {
      for (const ext of exts) {
         const candidate = base + ext;
         if (isFile(candidate)) return candidate;
      }
      return null;
   };

   if (path.isAbsolute(command) || command.includes('/') || (isWin && command.includes('\\')))
      return withExt(path.resolve(command));

   const dirs = (envValue(env, 'PATH') || '').split(isWin ? ';' : ':').filter(Boolean);
   for (const dir of dirs) {
      const found = withExt(path.join(dir.replace(/^"(.*)"$/, '$1'), command));
      if (found) return found;
   }
   return null;
}

function killTree (child: ChildProcess) {
   if (child.exitCode !== null || child.signalCode !== null) return;

   if (process.platform === 'win32')
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => undefined);
   else {
      try {
         process.kill(-child.pid, 'SIGTERM');
      }
      catch (_) {
         child.kill('SIGTERM');
      }
      setTimeout(() => {
         try {
            process.kill(-child.pid, 'SIGKILL');
         }
         catch (_) {}
      }, KILL_GRACE_MS).unref();
   }
}

/** Starts an ACP agent as a child process speaking JSON-RPC on stdio */
export function spawnAgent (config: AiAgentConfig, opts: { env?: NodeJS.ProcessEnv } = {}): AgentProcess {
   const env: NodeJS.ProcessEnv = { ...(opts.env ?? process.env) };
   // Inherited from VS Code / Electron tooling: would make an Electron-based agent start as plain Node
   delete env.ELECTRON_RUN_AS_NODE;
   restoreSystemOpenSslConfig(env);
   Object.assign(env, config.env);

   const executable = resolveExecutable(config.command, env);
   if (!executable)
      throw new AiError('agent-not-found', `Agent command not found: ${config.command}`);

   const isWin = process.platform === 'win32';
   // cross-spawn runs npm `.cmd` shims through cmd.exe with correct quoting of the arguments
   const child = crossSpawn(executable, config.args, {
      env,
      stdio: 'pipe',
      windowsHide: true,
      detached: !isWin // own process group, so the whole tree can be killed
   });

   let stderr = '';
   child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-STDERR_TAIL);
   });
   // A dead agent must not crash main with EPIPE
   child.stdin.on('error', () => undefined);
   child.on('error', () => undefined);

   const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));

   return {
      pid: child.pid,
      stdin: child.stdin,
      stdout: child.stdout,
      stderrTail: () => stderr,
      onExit: cb => child.once('exit', cb),
      async kill () {
         killTree(child);
         await exited;
      }
   };
}
