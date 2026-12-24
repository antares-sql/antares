import { SshHostPreview } from 'common/interfaces/antares';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
   expandCommand,
   expandPath,
   JumpHost,
   loadSshConfig,
   nodeSshConfigFs,
   parseProxyJump,
   proxyCommandJump,
   resolveSshHost,
   SshConfigEntry,
   userSshDir
} from './sshConfigFile';

/*
 * SSH tunnels of the connections with "Read ~/.ssh/config": the alias of the connection is resolved like
 * `ssh <alias>` does (host name, user, port, keys, agent, jump hosts); what the connection sets wins.
 */

/** One attempt of ssh2's `authHandler` list, tried in order */
export type SshAuthMethod =
   | { type: 'password'; username: string; password: string }
   | { type: 'publickey'; username: string; key: Buffer; passphrase?: string }
   | { type: 'agent'; username: string; agent: string };

export interface SshConfigDeps {
   entries: SshConfigEntry[];
   home: string;
   localUser: string;
   env: NodeJS.ProcessEnv;
   platform: NodeJS.Platform;
   /** null when the file doesn't exist or can't be read */
   readKey (file: string): Buffer | null;
   /** Agent sockets and pipes */
   exists (file: string): boolean;
}

export const nodeSshConfigDeps = (): SshConfigDeps => {
   const sshFs = nodeSshConfigFs();
   let localUser = '';
   try {
      localUser = os.userInfo().username;
   }
   catch (_) {}
   return {
      entries: loadSshConfig(sshFs),
      home: sshFs.home,
      localUser,
      env: process.env,
      platform: process.platform,
      readKey: file => {
         try {
            return fs.readFileSync(file);
         }
         catch (_) {
            return null;
         }
      },
      exists: file => {
         try {
            return fs.existsSync(file);
         }
         catch (_) {
            return false;
         }
      }
   };
};

/** Keys OpenSSH tries when the config names none */
const DEFAULT_KEYS = ['id_ed25519', 'id_ecdsa', 'id_rsa'];

const WINDOWS_AGENT_PIPE = '\\\\.\\pipe\\openssh-ssh-agent';

const MAX_JUMPS = 8;

/** What a hop of the tunnel will use, before reading the keys */
export interface SshHopPlan {
   alias: string;
   host: string;
   port: number;
   username: string;
   /** Key files, in the order they are tried */
   keyFiles: string[];
   agent?: string;
   /** IdentitiesOnly with key files: the agent is only for the keys that need a passphrase */
   agentForEncryptedKeys?: boolean;
   /** Command whose input and output carry the SSH connection (tokens expanded); only on the first hop */
   proxyCommand?: string;
}

export interface SshTunnelPlan {
   /** Jump hosts, first one first */
   jumps: SshHopPlan[];
   target: SshHopPlan;
}

export interface SshConnectionFields {
   sshHost?: string;
   sshUser?: string;
   sshPort?: number;
   sshKey?: string;
}

const agentOf = (identityAgent: string | undefined, deps: SshConfigDeps) => {
   let agent: string | undefined;
   if (identityAgent === 'none') return undefined;
   if (identityAgent && identityAgent !== 'SSH_AUTH_SOCK') agent = identityAgent;
   else if (deps.env.SSH_AUTH_SOCK) agent = deps.env.SSH_AUTH_SOCK;
   else if (deps.platform === 'win32') agent = WINDOWS_AGENT_PIPE;
   return agent && deps.exists(agent) ? agent : undefined;
};

const planHop = (alias: string, override: { user?: string; port?: number; key?: string }, deps: SshConfigDeps): SshHopPlan & { next?: JumpHost[] } => {
   const resolved = resolveSshHost(alias, deps.entries, deps, override);
   const username = override.user || resolved.user || deps.localUser;
   const agent = agentOf(resolved.identityAgent, deps);
   const agentForEncryptedKeys = resolved.identitiesOnly && resolved.identityFiles.length > 0;
   const keyFiles = override.key
      ? [override.key]
      : resolved.identityFiles.length
         ? resolved.identityFiles
         : DEFAULT_KEYS.map(name => path.join(userSshDir(deps.home), name));

   const port = override.port || resolved.port || 22;
   const tokens = { home: deps.home, localUser: deps.localUser, env: deps.env, alias, hostName: resolved.hostName, port, remoteUser: username };

   let next: JumpHost[] | undefined;
   let proxyCommand: string | undefined;
   if (resolved.proxyJump)
      next = parseProxyJump(resolved.proxyJump);
   else if (resolved.proxyCommand && resolved.proxyCommand.toLowerCase() !== 'none') {
      const jump = proxyCommandJump(resolved.proxyCommand);
      if (jump) {
         // The key of the jump host is read with its own tokens (%h = the jump host)
         if (jump.identityFile) jump.identityFile = expandPath(jump.identityFile, { ...tokens, alias: jump.host, hostName: jump.host });
         next = [jump];
      }
      else
         proxyCommand = expandCommand(resolved.proxyCommand, tokens);
   }

   return {
      alias,
      host: resolved.hostName,
      port,
      username,
      keyFiles,
      ...(agent ? { agent } : {}),
      ...(agent && agentForEncryptedKeys ? { agentForEncryptedKeys } : {}),
      ...(proxyCommand ? { proxyCommand } : {}),
      ...(next ? { next } : {})
   };
};

/** Hosts and credentials of the tunnel of a connection, without reading its keys */
export function planSshTunnel (conn: SshConnectionFields, deps: SshConfigDeps): SshTunnelPlan {
   const alias = (conn.sshHost ?? '').trim();
   if (!alias) throw new Error('No SSH host');

   const { next, ...target } = planHop(alias, { user: conn.sshUser, port: Number(conn.sshPort) || undefined, key: conn.sshKey }, deps);
   const jumps: SshHopPlan[] = [];
   const seen = new Set([alias.toLowerCase()]);

   // ProxyJump a,b: a first, then b through a; the ProxyJump of a (in its own block) comes before a
   const addJumps = (hosts: JumpHost[] | undefined, depth: number) => {
      if (!hosts?.length) return;
      if (depth > MAX_JUMPS) throw new Error('Too many jump hosts in ~/.ssh/config');
      const [first, ...rest] = hosts;
      const planned = [first, ...rest].map((jump, i) => {
         const key = jump.host.toLowerCase();
         if (seen.has(key)) throw new Error(`The jump hosts of "${alias}" in ~/.ssh/config loop on "${jump.host}"`);
         seen.add(key);
         const hop = planHop(jump.host, { user: jump.user, port: jump.port, key: jump.identityFile }, deps);
         // Like OpenSSH, only the first jump host goes through its own jump hosts or command
         if (i > 0) {
            delete hop.next;
            delete hop.proxyCommand;
         }
         return hop;
      });
      addJumps(planned[0].next, depth + 1);
      for (const hop of planned) {
         delete hop.next;
         jumps.push(hop);
      }
   };
   addJumps(next, 1);

   return { jumps, target };
}

/** True for a private key protected by a passphrase (OpenSSH format or PEM) */
export const isEncryptedKey = (key: Buffer) => {
   const text = key.toString('utf8');
   if (/^Proc-Type:\s*4,ENCRYPTED/m.test(text) || text.includes('BEGIN ENCRYPTED PRIVATE KEY')) return true;
   const openssh = /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END OPENSSH PRIVATE KEY-----/.exec(text);
   if (!openssh) return false;
   // "openssh-key-v1\0", then the cipher name (uint32 length + ASCII): "none" when not encrypted
   const data = Buffer.from(openssh[1].replace(/\s+/g, ''), 'base64');
   const magic = 'openssh-key-v1\0'.length;
   try {
      const length = data.readUInt32BE(magic);
      return data.subarray(magic + 4, magic + 4 + length).toString('ascii') !== 'none';
   }
   catch (_) {
      return false;
   }
};

/**
 * Attempts of a hop, as OpenSSH orders them: the password typed in the connection, the keys
 * (unreadable keys, and encrypted ones without their passphrase, are left out), then the agent
 */
export function hopAuthMethods (
   hop: SshHopPlan,
   credentials: { password?: string; passphrase?: string },
   deps: SshConfigDeps,
   isJump = false
) {
   const methods: SshAuthMethod[] = [];
   const skipped: string[] = [];
   const { username } = hop;

   if (credentials.password) methods.push({ type: 'password', username, password: credentials.password });

   for (const file of hop.keyFiles) {
      const key = deps.readKey(file);
      if (!key) continue;
      if (!credentials.passphrase && isEncryptedKey(key)) {
         skipped.push(file);
         continue;
      }
      methods.push({ type: 'publickey', username, key, ...(credentials.passphrase ? { passphrase: credentials.passphrase } : {}) });
   }

   if (hop.agent && (!hop.agentForEncryptedKeys || skipped.length)) methods.push({ type: 'agent', username, agent: hop.agent });

   if (!methods.length) {
      throw new Error(skipped.length
         ? `Can't authenticate to ${hop.alias}: enter the passphrase of ${skipped.join(', ')}, or add the key to an SSH agent`
         : isJump
            ? `Can't authenticate to the jump host ${hop.alias}: add a key for it to ~/.ssh/config or an SSH agent`
            : `Can't authenticate to ${hop.alias}: enter a password or a private key, or add one to ~/.ssh/config or an SSH agent`);
   }
   return methods;
}

/** Tunnel params of a connection that reads ~/.ssh/config */
export function sshParamsFromConfig (
   conn: SshConnectionFields & { sshPass?: string; sshPassphrase?: string },
   keepaliveInterval: number | undefined,
   deps: SshConfigDeps = nodeSshConfigDeps()
) {
   const plan = planSshTunnel(conn, deps);
   const passphrase = conn.sshPassphrase || undefined;

   const hopParams = (hop: SshHopPlan, password?: string, isJump = false) => ({
      host: hop.host,
      port: hop.port,
      username: hop.username,
      // ssh2 parses these before connecting: the attempts carry the credentials instead
      password: '',
      passphrase: '',
      authHandler: hopAuthMethods(hop, { password, passphrase }, deps, isJump),
      ...(hop.proxyCommand ? { proxyCommand: hop.proxyCommand } : {}),
      ...(keepaliveInterval ? { keepaliveInterval } : {})
   });

   return {
      ...hopParams(plan.target, conn.sshPass),
      ...(plan.jumps.length ? { jumps: plan.jumps.map(hop => hopParams(hop, undefined, true)) } : {})
   };
}

const hopLabel = (hop: SshHopPlan) => `${hop.username}@${hop.host}:${hop.port}`;

/** Start of a command, enough to recognize it: `aws ssm start-session` */
const commandLabel = (command: string) => {
   const words = command.trim().split(/\s+/);
   const label: string[] = [];
   for (const word of words) {
      if (word.startsWith('-') || label.length === 3) break;
      label.push(label.length ? word : word.split(/[/\\]/).pop());
   }
   return label.join(' ');
};

export function previewSshHost (conn: SshConnectionFields, deps: SshConfigDeps = nodeSshConfigDeps()): SshHostPreview {
   const plan = planSshTunnel(conn, deps);
   const { agent, agentForEncryptedKeys, keyFiles } = plan.target;
   const needsPassphrase = (file: string) => {
      const key = deps.readKey(file);
      return !!key && isEncryptedKey(key);
   };
   return {
      target: hopLabel(plan.target),
      user: plan.target.username,
      port: plan.target.port,
      jumps: plan.jumps.map(hopLabel),
      keyFiles: keyFiles.filter(file => deps.readKey(file) !== null),
      agent: !!agent && (!agentForEncryptedKeys || keyFiles.some(needsPassphrase)),
      proxyCommand: (plan.jumps[0] ?? plan.target).proxyCommand ? commandLabel((plan.jumps[0] ?? plan.target).proxyCommand) : null
   };
}
