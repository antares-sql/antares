import { ChildProcess, execFile, spawn as nodeSpawn } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';

/*
 * `ProxyCommand` of ~/.ssh/config (e.g. `aws ssm start-session ...`): like OpenSSH, the SSH connection runs
 * over the standard input and output of the command. The SSH library connects to a local port instead:
 * every connection to it (the first one and each reconnection) starts the command again.
 */

export type ProxySpawn = (command: string) => ChildProcess;

export const isFlatpak = () => !!process.env.FLATPAK_ID || fs.existsSync('/.flatpak-info');

/** Through the shell of the system, as OpenSSH does; on the host when the app is a Flatpak */
export const defaultProxySpawn: ProxySpawn = command => isFlatpak()
   ? nodeSpawn('flatpak-spawn', ['--host', '--watch-bus', 'sh', '-lc', command], { stdio: 'pipe' })
   : nodeSpawn(command, { shell: true, windowsHide: true, stdio: 'pipe' });

const MAX_STDERR = 4000;

/** On Windows the command runs under cmd.exe: its whole tree is ended (aws.exe, session-manager-plugin...) */
const killTree = (child: ChildProcess) => {
   if (child.exitCode !== null || child.killed) return;
   try {
      if (process.platform === 'win32' && child.pid)
         execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, (): void => undefined);
      else
         child.kill();
   }
   catch (_) {}
};

export class ProxyCommandBridge {
   private readonly _command: string;
   private readonly _spawn: ProxySpawn;
   private _server?: net.Server;
   private readonly _children = new Set<ChildProcess>();
   private _stderr = '';
   private _spawnError?: Error;
   private _onFailure?: (message: string) => void;

   constructor (command: string, spawn: ProxySpawn = defaultProxySpawn) {
      this._command = command;
      this._spawn = spawn;
   }

   /** Starts listening on 127.0.0.1 and returns the port */
   start (): Promise<number> {
      const server = net.createServer(socket => this._pipe(socket));
      this._server = server;
      return new Promise((resolve, reject) => {
         server.once('error', reject);
         server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
      });
   }

   /** Called when the command ends with an error before sending anything (nothing to retry: e.g. an expired login) */
   onFailure (callback: (message: string) => void) {
      this._onFailure = callback;
   }

   /** Why the command failed, if it said so (its standard error, or why it couldn't start) */
   get failure (): string {
      if (this._spawnError) return this._spawnError.message;
      return this._stderr.trim();
   }

   private _pipe (socket: net.Socket) {
      let child: ChildProcess;
      try {
         child = this._spawn(this._command);
      }
      catch (err) {
         this._spawnError = err;
         socket.destroy();
         return;
      }
      this._children.add(child);
      this._stderr = '';

      child.stderr?.on('data', (data: Buffer) => {
         this._stderr = (this._stderr + data.toString()).slice(-MAX_STDERR);
      });
      let answered = false;
      child.stdout.once('data', () => {
         answered = true;
      });
      child.on('error', err => {
         this._spawnError = err;
         socket.destroy();
         this._onFailure?.(this.failure);
      });
      child.on('close', code => {
         this._children.delete(child);
         socket.end();
         if (code && !answered) this._onFailure?.(this.failure || `exit code ${code}`);
      });

      child.stdout.pipe(socket);
      socket.pipe(child.stdin);
      // Writing to a command that ended: the close of the socket is enough
      child.stdin.on('error', (): void => undefined);
      socket.on('error', (): void => undefined);
      socket.on('close', () => killTree(child));
   }

   close () {
      for (const child of this._children) killTree(child);
      this._children.clear();
      try {
         this._server?.close();
      }
      catch (_) {}
      this._server = undefined;
   }
}
