import SSH2Promise = require('@fabio286/ssh2-promise');
import SSHConfig from '@fabio286/ssh2-promise/lib/sshConfig';

import { ProxyCommandBridge } from './ProxyCommandBridge';
import { getHostKeyVerifier, HostKeyVerifier } from './sshHostKeys';

export interface SshClient {
   addTunnel (options: { remoteAddr: string; remotePort: number; localPort: { port: number; host: string } }): Promise<{ localPort: number }>;
   on? (event: 'ssh', listener: (status: string) => void): unknown;
   /** The connections of the hops */
   deregister?: { sshConnection: { config: SSHConfig } }[];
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

/** A dead session (computer suspended, other network) is noticed after about 45 seconds */
const KEEPALIVE = { keepaliveInterval: 15 * 1000, keepaliveCountMax: 3 };

/** Where the tunnels listen: only this computer can use them. Not `localhost`, that would be tried as ::1 first */
export const TUNNEL_HOST = '127.0.0.1';

let lastTunnel = 0;

/**
 * One SSH tunnel per database connection.
 * `open()` is idempotent: every connection of the client (pool, query tabs, export/import workers)
 * goes through the same local port, and `close()` tears it down. A tunnel that drops is opened again by `ready()`, on
 * the same port: the pools already have it in their configuration.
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
   /** What `open()` was asked for, until `close()` */
   private _remote?: { addr: string; port: number };
   private _localPort?: number;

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
         const opening = this._open(remoteAddr, remotePort).catch(err => {
            if (this._opening === opening) this._opening = undefined;
            throw err;
         });
         this._opening = opening;
      }
      return this._opening;
   }

   /** To call before using a connection of the tunnel: opens it again if it dropped */
   async ready () {
      if (this._remote) await this.open(this._remote.addr, this._remote.port);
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
               ...KEEPALIVE,
               ...sshConfig,
               ...(connectTo ?? {}),
               // Opened again for a query that waits: the network is back or it isn't, the next one will try again
               reconnect: !this._localPort,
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
         // The SSH library shares the connections with the same id, by default user@host:port: closing one would close
         // the tunnels of every database behind the same server
         const id = ++lastTunnel;
         configs.forEach((config, i) => {
            config.uniqueId ??= `antares-${id}-${i}`;
         });
         const ssh = this._factory(configs.length > 1 ? configs : configs[0]);
         this._ssh = ssh;
         ssh.on?.('ssh', status => {
            if (status === 'disconnect' && this._ssh === ssh && this._tunnelOpen) this._reset();
         });

         // The library gives it to listen() as it is: with the port alone the database would be reachable from the network
         const localPort = { port: this._localPort ?? 0, host: TUNNEL_HOST };
         const adding = ssh.addTunnel({ remoteAddr, remotePort, localPort });
         adding.catch((): void => undefined); // after a refusal it fails later, in the background
         const tunnel = await Promise.race([adding, refused]);
         this._tunnelOpen = true;
         // From now on it's opened again by ready(): the library would open a session that nobody uses
         for (const { sshConnection } of ssh.deregister ?? []) sshConnection.config.reconnect = false;
         this._remote = { addr: remoteAddr, port: remotePort };
         this._localPort = tunnel.localPort;
         return tunnel.localPort;
      }
      catch (err) {
         // What the command printed (e.g. an expired AWS session) says more than the SSH error
         const failure = this._bridge?.failure;
         this._reset();
         if (!err) // The library gives nothing when the server closes the connection before its greeting
            throw new Error('The SSH server closed the connection');
         if (failure && !String(err?.message).startsWith('ProxyCommand failed'))
            throw new Error(`ProxyCommand failed: ${failure}${err?.message ? ` (${err.message})` : ''}`);
         throw err;
      }
   }

   close () {
      this._remote = undefined;
      this._localPort = undefined;
      this._reset();
   }

   private _reset () {
      if (this._ssh) {
         // closeTunnel() of ssh2-promise connects first: on a connection that failed it would retry and
         // reject. Only a tunnel that opened is closed, and closing errors are not unhandled rejections
         const ssh = this._ssh;
         if (this._tunnelOpen) closeQuietly(() => ssh.closeTunnel());
         closeQuietly(() => ssh.close());
      }
      this._bridge?.close();
      this._bridge = undefined;
      this._ssh = undefined;
      this._opening = undefined;
      this._tunnelOpen = false;
   }
}
