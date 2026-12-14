import SSH2Promise = require('@fabio286/ssh2-promise');
import SSHConfig from '@fabio286/ssh2-promise/lib/sshConfig';

import { getHostKeyVerifier, HostKeyVerifier } from './sshHostKeys';

export interface SshClient {
   addTunnel (options: { remoteAddr: string; remotePort: number }): Promise<{ localPort: number }>;
   closeTunnel (): unknown;
   close (): unknown;
}

export type SshClientFactory = (config: SSHConfig) => SshClient;

const closeQuietly = (close: () => unknown) => {
   try {
      Promise.resolve(close()).catch((): void => undefined);
   }
   catch (_) {}
};

const defaultFactory: SshClientFactory = config => new SSH2Promise(config) as unknown as SshClient;

/**
 * One SSH tunnel per database connection.
 * `open()` is idempotent: every connection of the client (pool, query tabs, export/import workers)
 * goes through the same local port, and `close()` tears it down.
 */
export class SshTunnel {
   private readonly _config: SSHConfig;
   private readonly _factory: SshClientFactory;
   private readonly _verifier: HostKeyVerifier | null | undefined;
   private _ssh?: SshClient;
   private _opening?: Promise<number>;
   private _tunnelOpen = false;

   /** `verifier`: checks the server's host key (default: the one registered by main, if any) */
   constructor (config: SSHConfig, factory: SshClientFactory = defaultFactory, verifier?: HostKeyVerifier | null) {
      // Empty credentials make the SSH library try (and fail) them: drop them instead
      const { password, passphrase, ...rest } = config;
      this._config = {
         ...rest,
         ...(password ? { password } : {}),
         ...(passphrase ? { passphrase } : {})
      };
      this._factory = factory;
      this._verifier = verifier;
   }

   get isOpen () {
      return !!this._ssh;
   }

   /** Opens the tunnel (once) and returns the local port forwarding to remoteAddr:remotePort */
   open (remoteAddr: string, remotePort: number): Promise<number> {
      if (!this._opening) {
         this._opening = this._open(remoteAddr, remotePort).catch(err => {
            this._opening = undefined;
            throw err;
         });
      }
      return this._opening;
   }

   private async _open (remoteAddr: string, remotePort: number) {
      const verifier = this._verifier === undefined ? getHostKeyVerifier() : this._verifier;
      // A refused host key ends the opening at once (the SSH library would retry it a few times first)
      let refuse: (err: Error) => void;
      const refused = new Promise<never>((_resolve, reject) => {
         refuse = reject;
      });
      refused.catch((): void => undefined); // a refusal on a later reconnection has no one waiting
      // The SSH library retries a refused handshake: refuse those retries without asking the user again
      let refusedHere = false;

      try {
         const host = this._config.host;
         const port = Number(this._config.port) || 22;
         this._ssh = this._factory({
            ...this._config,
            reconnect: true,
            reconnectTries: 3,
            debug: process.env.NODE_ENV !== 'production' ? (s: string) => console.log(s) : null,
            ...(verifier
               ? {
                  hostVerifier: (key: Buffer, verify: (trusted: boolean) => void) => {
                     if (refusedHere) return verify(false);
                     verifier(host, port, key)
                        .catch((): boolean => false)
                        .then(trusted => {
                           if (!trusted) {
                              refusedHere = true;
                              refuse(new Error(`The SSH host key of ${host}:${port} is not trusted: connection cancelled`));
                           }
                           try {
                              verify(trusted);
                           }
                           catch (_) {} // handshake already timed out: a retry will verify again
                        });
                  }
               }
               : {})
         } as SSHConfig);

         const adding = this._ssh.addTunnel({ remoteAddr, remotePort });
         adding.catch((): void => undefined); // after a refusal it fails later, in the background
         const tunnel = await Promise.race([adding, refused]);
         this._tunnelOpen = true;
         return tunnel.localPort;
      }
      catch (err) {
         this.close();
         throw err;
      }
   }

   close () {
      if (this._ssh) {
         // closeTunnel() of ssh2-promise connects first: on a connection that failed it would retry and
         // reject. Only a tunnel that opened is closed, and closing errors are not unhandled rejections
         if (this._tunnelOpen) closeQuietly(() => this._ssh.closeTunnel());
         closeQuietly(() => this._ssh.close());
      }
      this._ssh = undefined;
      this._opening = undefined;
      this._tunnelOpen = false;
   }
}
