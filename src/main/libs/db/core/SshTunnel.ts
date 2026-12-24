import SSH2Promise = require('@fabio286/ssh2-promise');
import SSHConfig from '@fabio286/ssh2-promise/lib/sshConfig';

import { ProxyCommandBridge } from './ProxyCommandBridge';
import { getHostKeyVerifier, HostKeyVerifier } from './sshHostKeys';

export interface SshClient {
   addTunnel (options: { remoteAddr: string; remotePort: number }): Promise<{ localPort: number }>;
   closeTunnel (): unknown;
   close (): unknown;
}

/** Several configs = jump hosts first, the tunnel's server last */
export type SshClientFactory = (config: SSHConfig | SSHConfig[]) => SshClient;

/** A hop of the tunnel; `proxyCommand` (first hop only): the command its connection runs over */
export type SshHopConfig = SSHConfig & { proxyCommand?: string };

/** `jumps`: hosts to go through first (ProxyJump), first one first */
export type SshTunnelConfig = SshHopConfig & { jumps?: SshHopConfig[] };

/** Starts the local end of a ProxyCommand */
export type ProxyBridgeFactory = (command: string) => Pick<ProxyCommandBridge, 'start' | 'close' | 'failure' | 'onFailure'>;

/** Empty credentials make the SSH library try (and fail) them: drop them instead */
const withoutEmptyCredentials = ({ password, passphrase, ...rest }: SshHopConfig): SshHopConfig => ({
   ...rest,
   ...(password ? { password } : {}),
   ...(passphrase ? { passphrase } : {})
});

const closeQuietly = (close: () => unknown) => {
   try {
      Promise.resolve(close()).catch((): void => undefined);
   }
   catch (_) {}
};

const defaultFactory: SshClientFactory = config => new SSH2Promise(config as SSHConfig) as unknown as SshClient;

const defaultBridgeFactory: ProxyBridgeFactory = command => new ProxyCommandBridge(command);

/**
 * One SSH tunnel per database connection.
 * `open()` is idempotent: every connection of the client (pool, query tabs, export/import workers)
 * goes through the same local port, and `close()` tears it down.
 */
export class SshTunnel {
   private readonly _config: SshHopConfig;
   private readonly _jumps: SshHopConfig[];
   private readonly _factory: SshClientFactory;
   private readonly _verifier: HostKeyVerifier | null | undefined;
   private readonly _bridgeFactory: ProxyBridgeFactory;
   private _bridge?: ReturnType<ProxyBridgeFactory>;
   private _ssh?: SshClient;
   private _opening?: Promise<number>;
   private _tunnelOpen = false;

   /** `verifier`: checks the server's host key (default: the one registered by main, if any) */
   constructor (
      config: SshTunnelConfig,
      factory: SshClientFactory = defaultFactory,
      verifier?: HostKeyVerifier | null,
      bridgeFactory: ProxyBridgeFactory = defaultBridgeFactory
   ) {
      const { jumps, ...target } = config;
      this._config = withoutEmptyCredentials(target);
      this._jumps = (jumps ?? []).map(withoutEmptyCredentials);
      this._factory = factory;
      this._verifier = verifier;
      this._bridgeFactory = bridgeFactory;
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
         /** `config` is the hop as configured: its host key is checked under that name, also through a ProxyCommand */
         const hop = (config: SshHopConfig, last: boolean, connectTo?: { host: string; port: number }): SSHConfig => {
            const host = config.host;
            const port = Number(config.port) || 22;
            const sshConfig: SshHopConfig = { ...config };
            delete sshConfig.proxyCommand;
            return {
               ...sshConfig,
               ...(connectTo ?? {}),
               reconnect: true,
               reconnectTries: 3,
               // The next hop goes through a forwarded channel (like ssh -W), no program needed on the jump host
               ...(last ? {} : { hoppingTool: 'native' }),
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
            } as SSHConfig;
         };

         const hops = [...this._jumps, this._config];
         // Only the first hop opens a connection of its own: a ProxyCommand there runs behind a local port
         let connectTo: { host: string; port: number } | undefined;
         if (hops[0].proxyCommand) {
            this._bridge = this._bridgeFactory(hops[0].proxyCommand);
            // The SSH library would retry for several seconds a command that can only fail again
            this._bridge.onFailure(message => refuse(new Error(`ProxyCommand failed: ${message}`)));
            connectTo = { host: '127.0.0.1', port: await this._bridge.start() };
         }
         const configs = hops.map((config, i) => hop(config, i === hops.length - 1, i === 0 ? connectTo : undefined));
         // The SSH library shares the connections with the same id, by default user@host:port: behind another
         // jump host the same (private) address is another server
         for (let i = 1; i < configs.length; i++) {
            configs[i].uniqueId = configs.slice(0, i + 1)
               .map(({ username, host, port }) => `${username}@${host}:${port ?? 22}`)
               .join(' > ');
         }
         this._ssh = this._factory(configs.length > 1 ? configs : configs[0]);

         const adding = this._ssh.addTunnel({ remoteAddr, remotePort });
         adding.catch((): void => undefined); // after a refusal it fails later, in the background
         const tunnel = await Promise.race([adding, refused]);
         this._tunnelOpen = true;
         return tunnel.localPort;
      }
      catch (err) {
         // What the command printed (e.g. an expired AWS session) says more than the SSH error
         const failure = this._bridge?.failure;
         this.close();
         if (failure && !String(err?.message).startsWith('ProxyCommand failed'))
            throw new Error(`ProxyCommand failed: ${failure}${err?.message ? ` (${err.message})` : ''}`);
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
      this._bridge?.close();
      this._bridge = undefined;
      this._ssh = undefined;
      this._opening = undefined;
      this._tunnelOpen = false;
   }
}
