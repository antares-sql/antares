import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/*
 * OpenSSH client configuration (~/.ssh/config) for the SSH tunnels: a host alias gives the host name, user,
 * port, keys, agent and jump hosts, as `ssh <alias>` would use them.
 * Supported: `Host` patterns (* ? !), `Match all`, `Include` (with * ? in file names), first value wins,
 * every `IdentityFile`, the tokens %% %d %h %n %p %r %u and ~ and ${VAR}.
 * Other `Match` blocks never apply.
 */

export interface SshConfigEntry {
   /** Host patterns of the block, null for a `Match` block that is not `Match all` */
   patterns: string[] | null;
   /** Keywords in lower case, in the order of the file */
   options: [string, string[]][];
}

export interface SshConfigFs {
   home: string;
   /** null when the file can't be read */
   readFile (file: string): string | null;
   /** null when the directory can't be read */
   listDir (dir: string): string[] | null;
}

export interface ResolvedSshHost {
   /** The alias as written in the connection */
   alias: string;
   hostName: string;
   user?: string;
   port?: number;
   /** Expanded paths, in order */
   identityFiles: string[];
   identitiesOnly: boolean;
   /** Expanded path, 'none' to disable the agent */
   identityAgent?: string;
   /** As written: [user@]host[:port] items separated by commas, or 'none' */
   proxyJump?: string;
   proxyCommand?: string;
}

const MAX_INCLUDE_DEPTH = 16;

export const nodeSshConfigFs = (): SshConfigFs => ({
   home: os.homedir(),
   readFile: file => {
      try {
         return fs.readFileSync(file, 'utf8');
      }
      catch (_) {
         return null;
      }
   },
   listDir: dir => {
      try {
         return fs.readdirSync(dir);
      }
      catch (_) {
         return null;
      }
   }
});

export const userSshDir = (home: string) => path.join(home, '.ssh');
export const userSshConfigPath = (home: string) => path.join(userSshDir(home), 'config');

/** Splits the arguments of a line: blanks separate them, double quotes group them */
const splitArgs = (text: string) => {
   const args: string[] = [];
   const re = /"([^"]*)"|(\S+)/g;
   let match: RegExpExecArray | null;
   while ((match = re.exec(text)))
      args.push(match[1] ?? match[2]);
   return args;
};

/** Keywords whose value is a command line, taken whole */
const COMMAND_KEYWORDS = new Set(['proxycommand', 'localcommand', 'remotecommand', 'knownhostscommand']);

const globToRegExp = (glob: string) =>
   new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');

/** Files of an `Include` argument: relative to ~/.ssh, `*` and `?` in the file name */
const includedFiles = (arg: string, sshFs: SshConfigFs) => {
   let file = arg.replace(/^~(?=$|[/\\])/, sshFs.home);
   if (!path.isAbsolute(file)) file = path.join(userSshDir(sshFs.home), file);
   const base = path.basename(file);
   if (!/[*?]/.test(base)) return [file];
   const dir = path.dirname(file);
   const re = globToRegExp(base);
   return (sshFs.listDir(dir) ?? []).filter(name => re.test(name)).sort().map(name => path.join(dir, name));
};

/** Blocks of a config file, includes inlined where they are */
export function parseSshConfig (text: string, sshFs: SshConfigFs, depth = 0, initialPatterns: string[] | null = ['*']): SshConfigEntry[] {
   const entries: SshConfigEntry[] = [];
   let current: SshConfigEntry = { patterns: initialPatterns, options: [] };
   entries.push(current);

   for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const match = /^(\S+?)(?:\s*=\s*|\s+)(.*)$/.exec(line);
      if (!match) continue;
      const keyword = match[1].toLowerCase();
      // Commands are run by a shell: their quotes are theirs, kept as written
      const args = COMMAND_KEYWORDS.has(keyword) ? [match[2].trim()] : splitArgs(match[2].replace(/\s+#.*$/, ''));
      if (!args.length) continue;

      if (keyword === 'host') {
         current = { patterns: args, options: [] };
         entries.push(current);
      }
      else if (keyword === 'match') {
         current = { patterns: args.length === 1 && args[0].toLowerCase() === 'all' ? ['*'] : null, options: [] };
         entries.push(current);
      }
      else if (keyword === 'include') {
         if (depth >= MAX_INCLUDE_DEPTH) continue;
         for (const arg of args) {
            for (const file of includedFiles(arg, sshFs)) {
               const content = sshFs.readFile(file);
               if (content !== null)
                  entries.push(...parseSshConfig(content, sshFs, depth + 1, current.patterns));
            }
         }
         // What follows the Include still belongs to the block that contains it
         current = { patterns: current.patterns, options: [] };
         entries.push(current);
      }
      else
         current.options.push([keyword, args]);
   }

   return entries.filter(entry => entry.options.length);
}

/** Reads ~/.ssh/config (and its includes); no file = no entries */
export function loadSshConfig (sshFs: SshConfigFs = nodeSshConfigFs()): SshConfigEntry[] {
   const content = sshFs.readFile(userSshConfigPath(sshFs.home));
   return content === null ? [] : parseSshConfig(content, sshFs);
}

const matchesHost = (alias: string, patterns: string[] | null) => {
   if (!patterns) return false;
   let matched = false;
   for (const pattern of patterns) {
      const negated = pattern.startsWith('!');
      if (globToRegExp(negated ? pattern.slice(1) : pattern).test(alias)) {
         if (negated) return false;
         matched = true;
      }
   }
   return matched;
};

/** Host aliases written in the config (no patterns), for suggestions */
export function listSshHosts (entries: SshConfigEntry[]): string[] {
   const hosts = new Set<string>();
   for (const entry of entries) {
      for (const pattern of entry.patterns ?? [])
         if (!/[*?!]/.test(pattern)) hosts.add(pattern);
   }
   return [...hosts];
}

export interface TokenContext {
   home: string;
   localUser: string;
   alias: string;
   hostName: string;
   port: number;
   remoteUser: string;
   env: NodeJS.ProcessEnv;
}

const tokenValue = (token: string, ctx: TokenContext) => ({
   '%': '%',
   d: ctx.home,
   h: ctx.hostName,
   n: ctx.alias,
   p: String(ctx.port),
   r: ctx.remoteUser,
   u: ctx.localUser
})[token];

/** Expands ~, ${VAR} and the % tokens of a path */
export const expandPath = (value: string, ctx: TokenContext) => value
   .replace(/^~(?=$|[/\\])/, ctx.home)
   .replace(/\$\{(\w+)\}/g, (_m, name: string) => ctx.env[name] ?? '')
   .replace(/%([%dhnpru])/g, (_m, token: string) => tokenValue(token, ctx));

/** Syntax of sh and cmd.exe, and a leading - that a program would read as an option */
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_COMMAND = /^-|[\s\x00-\x1f'"`$;&|<>(){}[\]*?!^%#~]|\\$/;

/**
 * Expands the % tokens of a command run by a shell (variables and ~ are left to it). Host and user can come from a
 * connection someone else wrote (an imported file): like OpenSSH, the ones with shell syntax are refused.
 */
export const expandCommand = (command: string, ctx: TokenContext) => command
   .replace(/%([%dhnpru])/g, (_m, token: string) => {
      const value = tokenValue(token, ctx);
      if ('hnr'.includes(token) && (UNSAFE_IN_COMMAND.test(value) || (token !== 'r' && value.includes('\\'))))
         throw new Error(`Invalid characters for a ProxyCommand in the SSH ${token === 'r' ? 'user' : 'host'}: ${value}`);
      return value;
   });

/**
 * Settings of an alias, as OpenSSH reads them: for each keyword the first value of the blocks that match.
 * `override` (values of the connection) wins over the file, like the options of the command line.
 */
export function resolveSshHost (
   alias: string,
   entries: SshConfigEntry[],
   ctx: Pick<TokenContext, 'home' | 'localUser' | 'env'>,
   override: { user?: string; port?: number } = {}
): ResolvedSshHost {
   const first: Record<string, string[]> = {};
   const identityFiles: string[] = [];

   for (const entry of entries) {
      if (!matchesHost(alias, entry.patterns)) continue;
      for (const [keyword, args] of entry.options) {
         if (keyword === 'identityfile') identityFiles.push(args[0]);
         else if (!(keyword in first)) first[keyword] = args;
      }
   }

   const hostName = (first.hostname?.[0] ?? alias).replace(/%([%h])/g, (_m, token: string) => token === 'h' ? alias : '%');
   const configPort = Number(first.port?.[0]) || undefined;
   const user = override.user || first.user?.[0];
   const port = override.port || configPort;
   const tokens: TokenContext = { ...ctx, alias, hostName, port: port || 22, remoteUser: user || ctx.localUser };
   const agent = first.identityagent?.[0];

   return {
      alias,
      hostName,
      user: first.user?.[0],
      port: configPort,
      identityFiles: identityFiles
         .filter(file => file.toLowerCase() !== 'none')
         .map(file => expandPath(file, tokens)),
      identitiesOnly: first.identitiesonly?.[0]?.toLowerCase() === 'yes',
      identityAgent: agent === undefined
         ? undefined
         : agent === 'none' || agent === 'SSH_AUTH_SOCK'
            ? agent
            : agent.startsWith('$') ? ctx.env[agent.slice(1)] ?? 'none' : expandPath(agent, tokens),
      proxyJump: first.proxyjump?.join(' '),
      proxyCommand: first.proxycommand?.join(' ')
   };
}

export interface JumpHost {
   host: string;
   user?: string;
   port?: number;
   /** `-i` of a `ProxyCommand ssh -W`, as written */
   identityFile?: string;
}

/** Items of `ProxyJump`: [user@]host[:port] or ssh://[user@]host[:port], IPv6 in brackets */
export function parseProxyJump (value: string): JumpHost[] {
   if (!value || value.toLowerCase() === 'none') return [];
   return value.split(',').map(item => item.trim()).filter(Boolean).map(item => {
      const match = /^(?:ssh:\/\/)?(?:([^@]+)@)?(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(item);
      if (!match) throw new Error(`Invalid ProxyJump host: ${item}`);
      return {
         host: match[2].replace(/^\[(.*)\]$/, '$1'),
         ...(match[1] ? { user: match[1] } : {}),
         ...(match[3] ? { port: Number(match[3]) } : {})
      };
   });
}

/**
 * The jump host of a `ProxyCommand ssh [options] -W %h:%p host` (the form ProxyJump replaced), opened by the app
 * itself; null for any other command, which runs as it is (ProxyCommandBridge).
 */
export function proxyCommandJump (command: string): JumpHost | null {
   if (!command || command.toLowerCase() === 'none') return null;
   const args = splitArgs(command);
   if (!/^(.*[/\\])?ssh(\.exe)?$/i.test(args[0] ?? '')) return null;

   const withValue = new Set(['-p', '-l', '-i', '-o', '-F', '-J', '-W', '-b', '-c', '-m', '-E', '-S', '-L', '-R', '-D']);
   const jump: JumpHost = { host: '' };
   let forwards = false;
   for (let i = 1; i < args.length; i++) {
      const arg = args[i];
      if (withValue.has(arg)) {
         const value = args[++i];
         if (arg === '-W') forwards = value === '%h:%p';
         else if (arg === '-p') jump.port = Number(value);
         else if (arg === '-l') jump.user = value;
         else if (arg === '-i') jump.identityFile = value;
         else if (arg === '-J' || arg === '-L' || arg === '-R' || arg === '-D') return null;
      }
      else if (arg.startsWith('-')) {
         if (arg.startsWith('-W')) forwards = arg.slice(2) === '%h:%p';
         else if (/^-[pliFoJ]./.test(arg)) {
            if (arg.startsWith('-p')) jump.port = Number(arg.slice(2));
            if (arg.startsWith('-l')) jump.user = arg.slice(2);
            if (arg.startsWith('-i')) jump.identityFile = arg.slice(2);
            if (arg.startsWith('-J')) return null;
         }
      }
      else if (!jump.host) {
         const parsed = parseProxyJump(arg)[0];
         jump.host = parsed.host;
         if (parsed.user) jump.user ??= parsed.user;
         if (parsed.port) jump.port ??= parsed.port;
      }
      else return null; // a remote command
   }
   return forwards && jump.host ? jump : null;
}
