import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { AiAgentConfig } from '../../../src/common/interfaces/ai';
import { resolveExecutable, spawnAgent } from '../../../src/main/libs/ai/acp/agentProcess';
import { AiError } from '../../../src/main/libs/ai/AiError';

const isWin = process.platform === 'win32';

/** An "agent" that is just Electron running as Node with an inline script */
const nodeAgent = (script: string): AiAgentConfig => ({
   id: 'test',
   name: 'Test',
   command: process.execPath,
   args: ['-e', script],
   env: { ELECTRON_RUN_AS_NODE: '1' }
});

const isAlive = (pid: number) => {
   try {
      process.kill(pid, 0);
      return true;
   }
   catch (_) {
      return false;
   }
};

const firstLine = (stream: NodeJS.ReadableStream) => new Promise<string>(resolve => {
   let buf = '';
   stream.on('data', chunk => {
      buf += chunk.toString();
      if (buf.includes('\n')) resolve(buf.split('\n')[0].trim());
   });
});

const waitUntil = async (cond: () => boolean, ms = 5000) => {
   const end = Date.now() + ms;
   while (!cond() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50));
   return cond();
};

describe('agent process', () => {
   it('resolves from PATH with PATHEXT', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-ai-'));
      const file = path.join(dir, isWin ? 'myagent.cmd' : 'myagent');
      fs.writeFileSync(file, isWin ? '@echo off\r\n' : '#!/bin/sh\n', { mode: 0o755 });
      const env = { PATH: dir, Path: dir, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
      expect(resolveExecutable('myagent', env)?.toLowerCase()).toBe(file.toLowerCase());
   });

   it('resolves absolute paths as they are', () => {
      expect(resolveExecutable(process.execPath, {})).toBe(process.execPath);
   });

   it('returns null for missing command', () => {
      expect(resolveExecutable('surely-not-an-agent-xyz', { PATH: os.tmpdir(), Path: os.tmpdir() })).toBeNull();
   });

   it('spawnAgent throws agent-not-found', () => {
      try {
         spawnAgent({ ...nodeAgent(''), command: 'surely-not-an-agent-xyz' });
         expect.unreachable();
      }
      catch (err) {
         expect(err).toBeInstanceOf(AiError);
         expect((err as AiError).code).toBe('agent-not-found');
      }
   });

   it('talks over stdio', async () => {
      const proc = spawnAgent(nodeAgent('process.stdin.on("data", d => process.stdout.write("echo:" + d))'));
      const line = firstLine(proc.stdout);
      proc.stdin.write('hi\n');
      expect(await line).toBe('echo:hi');
      await proc.kill();
   });

   it.runIf(isWin)('runs a .cmd shim with quoted arguments and kills its tree', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares ai '));
      fs.writeFileSync(
         path.join(dir, 'shimagent.cmd'),
         `@"${process.execPath}" -e "console.log(JSON.stringify(process.argv.slice(1))); setInterval(() => {}, 1000)" %*\r\n`
      );
      const proc = spawnAgent({
         id: 'shim',
         name: 'Shim',
         command: 'shimagent',
         args: ['a b', 'c&d', '50%'],
         env: { ELECTRON_RUN_AS_NODE: '1', PATH: `${dir};${process.env.PATH}` }
      });
      expect(JSON.parse(await firstLine(proc.stdout))).toEqual(['a b', 'c&d', '50%']);
      await proc.kill();
   });

   it('kill resolves and process is gone', async () => {
      const proc = spawnAgent(nodeAgent('setInterval(() => {}, 1000)'));
      const { pid } = proc;
      expect(isAlive(pid)).toBe(true);
      await proc.kill();
      expect(await waitUntil(() => !isAlive(pid))).toBe(true);
   });

   it('kills the whole tree', async () => {
      const proc = spawnAgent(nodeAgent(
         'const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });' +
         'console.log(c.pid); setInterval(() => {}, 1000);'
      ));
      const childPid = Number(await firstLine(proc.stdout));
      expect(isAlive(childPid)).toBe(true);
      await proc.kill();
      expect(await waitUntil(() => !isAlive(childPid))).toBe(true);
   });

   it('reports exit', async () => {
      const proc = spawnAgent(nodeAgent('process.exit(3)'));
      const code = await new Promise(resolve => proc.onExit(c => resolve(c)));
      expect(code).toBe(3);
   });

   it('keeps stderr tail', async () => {
      const proc = spawnAgent(nodeAgent('process.stderr.write("x".repeat(20000) + "END")'));
      await new Promise(resolve => proc.onExit(resolve));
      expect(proc.stderrTail().length).toBeLessThanOrEqual(8192);
      expect(proc.stderrTail().endsWith('END')).toBe(true);
   });

   it('passes the app environment', async () => {
      process.env.ELECTRON_RUN_AS_NODE_PROBE = '1';
      const proc = spawnAgent({ ...nodeAgent('console.log(process.env.ELECTRON_RUN_AS_NODE_PROBE)') });
      expect(await firstLine(proc.stdout)).toBe('1');
      await proc.kill();
      delete process.env.ELECTRON_RUN_AS_NODE_PROBE;
   });
});
