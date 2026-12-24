import * as net from 'net';
import { describe, expect, it, vi } from 'vitest';

import { buildClientParams } from '../../../src/main/libs/db/core/connectionParams';
import { defaultProxySpawn, ProxyCommandBridge } from '../../../src/main/libs/db/core/ProxyCommandBridge';
import {
   listSshHosts,
   loadSshConfig,
   parseProxyJump,
   parseSshConfig,
   proxyCommandJump,
   resolveSshHost,
   SshConfigFs
} from '../../../src/main/libs/db/core/sshConfigFile';
import {
   hopAuthMethods,
   isEncryptedKey,
   planSshTunnel,
   previewSshHost,
   SshConfigDeps,
   sshParamsFromConfig
} from '../../../src/main/libs/db/core/sshConfigTunnel';
import { HostKeyVerifier } from '../../../src/main/libs/db/core/sshHostKeys';
import { SshClient, SshTunnel } from '../../../src/main/libs/db/core/SshTunnel';

const HOME = '/home/me';

/** The app joins paths with the separator of the system, the tests are written with / */
const posix = (file: string) => file.replace(/\\/g, '/');

const fakeFs = (files: Record<string, string>): SshConfigFs => ({
   home: HOME,
   readFile: file => files[posix(file)] ?? null,
   listDir: dir => {
      const names = Object.keys(files).filter(file => file.startsWith(posix(dir) + '/')).map(file => file.slice(dir.length + 1));
      return names.length ? names.filter(name => !name.includes('/')) : null;
   }
});

/** Private key in the OpenSSH format, only the header matters here */
const opensshKey = (cipher: string) => {
   const name = Buffer.from(cipher, 'ascii');
   const length = Buffer.alloc(4);
   length.writeUInt32BE(name.length);
   const data = Buffer.concat([Buffer.from('openssh-key-v1\0', 'ascii'), length, name, Buffer.alloc(16)]);
   return Buffer.from(`-----BEGIN OPENSSH PRIVATE KEY-----\n${data.toString('base64')}\n-----END OPENSSH PRIVATE KEY-----\n`);
};

const PLAIN_KEY = opensshKey('none');
const ENCRYPTED_KEY = opensshKey('aes256-ctr');

const ctx = { home: HOME, localUser: 'me', env: {} };

const deps = (config: string, extra: Partial<SshConfigDeps> & { keys?: Record<string, Buffer>; sockets?: string[] } = {}): SshConfigDeps => {
   const { keys = {}, sockets = [], ...rest } = extra;
   return {
      entries: parseSshConfig(config, fakeFs({})),
      home: HOME,
      localUser: 'me',
      env: {},
      platform: 'linux',
      readKey: file => keys[posix(file)] ?? null,
      exists: file => sockets.includes(file),
      ...rest
   };
};

describe('ssh config file', () => {
   it('resolves an alias: first value wins, every IdentityFile is kept, keywords in any case', () => {
      const entries = parseSshConfig(`
# comment
Host prod
   HostName 10.0.0.5
   User deploy
   Port=2222
   IdentityFile ~/.ssh/prod_key

Host prod staging
   User ignored
   IdentityFile "%d/.ssh/id_%r@%h"

Host *
   user fallback
   IdentitiesOnly yes
`, fakeFs({}));

      expect(resolveSshHost('prod', entries, ctx)).toEqual({
         alias: 'prod',
         hostName: '10.0.0.5',
         user: 'deploy',
         port: 2222,
         identityFiles: ['/home/me/.ssh/prod_key', '/home/me/.ssh/id_deploy@10.0.0.5'],
         identitiesOnly: true,
         identityAgent: undefined,
         proxyJump: undefined,
         proxyCommand: undefined
      });
      expect(resolveSshHost('other', entries, ctx)).toMatchObject({ hostName: 'other', user: 'fallback', identityFiles: [] });
   });

   it('matches wildcards and negations, case-insensitively', () => {
      const entries = parseSshConfig(`
Host *.internal !secret.internal
   User ops
Host db-??
   Port 2200
`, fakeFs({}));

      expect(resolveSshHost('API.internal', entries, ctx).user).toBe('ops');
      expect(resolveSshHost('secret.internal', entries, ctx).user).toBeUndefined();
      expect(resolveSshHost('db-01', entries, ctx).port).toBe(2200);
      expect(resolveSshHost('db-001', entries, ctx).port).toBeUndefined();
   });

   it('expands %h in HostName and lets the values of the connection win in the tokens', () => {
      const entries = parseSshConfig(`
Host app
   HostName %h.example.com
   IdentityFile ~/keys/%r-%p
`, fakeFs({}));

      expect(resolveSshHost('app', entries, ctx, { user: 'root', port: 2022 })).toMatchObject({
         hostName: 'app.example.com',
         identityFiles: ['/home/me/keys/root-2022']
      });
   });

   it('reads includes (relative to ~/.ssh, with globs) in place, inside the block that contains them', () => {
      const sshFs = fakeFs({
         '/home/me/.ssh/config': 'Include config.d/*\nHost *\n   User late\n',
         '/home/me/.ssh/config.d/b.conf': 'Host b\n   HostName b.example\n',
         '/home/me/.ssh/config.d/a.conf': 'Host a\n   HostName a.example\n   User first\n',
         '/home/me/.ssh/config.d/notes.txt': 'Host notes\n'
      });
      const entries = loadSshConfig(sshFs);

      expect(listSshHosts(entries)).toEqual(['a', 'b']);
      expect(resolveSshHost('a', entries, ctx)).toMatchObject({ hostName: 'a.example', user: 'first' });
      expect(resolveSshHost('b', entries, ctx)).toMatchObject({ hostName: 'b.example', user: 'late' });
   });

   it('keeps a ProxyCommand as written, quotes and # included', () => {
      const entries = parseSshConfig('Host x\n ProxyCommand node -e "require(\'net\').connect(%p, \'%h\') # not a comment"\n', fakeFs({}));
      expect(resolveSshHost('x', entries, ctx).proxyCommand).toBe('node -e "require(\'net\').connect(%p, \'%h\') # not a comment"');
   });

   it('applies only `Match all` blocks', () => {
      const entries = parseSshConfig('Match host foo\n   User nope\nMatch all\n   Port 2022\n', fakeFs({}));
      expect(resolveSshHost('foo', entries, ctx)).toMatchObject({ user: undefined, port: 2022 });
   });

   it('has no entries without a config file', () => {
      expect(loadSshConfig(fakeFs({}))).toEqual([]);
   });

   it('lists the aliases, not the patterns', () => {
      const entries = parseSshConfig('Host a b *.x !c\n   User u\nHost a\n   Port 1\n', fakeFs({}));
      expect(listSshHosts(entries)).toEqual(['a', 'b']);
   });

   it('parses ProxyJump', () => {
      expect(parseProxyJump('none')).toEqual([]);
      expect(parseProxyJump('bastion, admin@gw:2222,ssh://u@[::1]:22')).toEqual([
         { host: 'bastion' },
         { host: 'gw', user: 'admin', port: 2222 },
         { host: '::1', user: 'u', port: 22 }
      ]);
   });

   it('turns `ProxyCommand ssh -W %h:%p host` into a jump host, nothing else', () => {
      expect(proxyCommandJump('ssh -W %h:%p bastion')).toEqual({ host: 'bastion' });
      expect(proxyCommandJump('/usr/bin/ssh -q -p 2222 -l admin -W %h:%p gw')).toEqual({ host: 'gw', port: 2222, user: 'admin' });
      expect(proxyCommandJump('ssh admin@gw -W %h:%p')).toEqual({ host: 'gw', user: 'admin' });
      expect(proxyCommandJump('ssh -i ~/.ssh/jump.pem -W %h:%p ec2-user@1.2.3.4')).toEqual({ host: '1.2.3.4', user: 'ec2-user', identityFile: '~/.ssh/jump.pem' });
      expect(proxyCommandJump('ssh bastion nc %h %p')).toBeNull();
      expect(proxyCommandJump('aws ssm start-session --target %h')).toBeNull();
   });
});

describe('ssh config tunnel', () => {
   const CONFIG = `
Host db
   HostName db.internal
   User dbadmin
   Port 2201
   IdentityFile ~/.ssh/db_key
   ProxyJump bastion

Host bastion
   HostName bastion.example.com
   User jump
   ProxyJump edge

Host edge
   HostName edge.example.com
`;

   it('plans the hops: jump hosts of the first jump host first, values of the connection win', () => {
      const plan = planSshTunnel({ sshHost: 'db', sshUser: 'other', sshPort: null }, deps(CONFIG));

      expect(plan.target).toEqual({
         alias: 'db',
         host: 'db.internal',
         port: 2201,
         username: 'other',
         keyFiles: ['/home/me/.ssh/db_key']
      });
      expect(plan.jumps.map(hop => `${hop.username}@${hop.host}:${hop.port}`)).toEqual([
         'me@edge.example.com:22',
         'jump@bastion.example.com:22'
      ]);
      expect(plan.jumps[0].keyFiles.map(posix)).toEqual(['/home/me/.ssh/id_ed25519', '/home/me/.ssh/id_ecdsa', '/home/me/.ssh/id_rsa']);
   });

   it('uses the key of the connection instead of the ones of the config', () => {
      expect(planSshTunnel({ sshHost: 'db', sshKey: '/keys/mine' }, deps(CONFIG)).target.keyFiles).toEqual(['/keys/mine']);
   });

   it('refuses loops', () => {
      expect(() => planSshTunnel({ sshHost: 'a' }, deps('Host a\n ProxyJump b\nHost b\n ProxyJump a\n'))).toThrow(/loop/);
   });

   it('opens `ProxyCommand ssh -W` itself, with the key given by -i', () => {
      const plan = planSshTunnel({ sshHost: 'a' }, deps('Host a\n ProxyCommand ssh -i ~/.ssh/%h.pem -W %h:%p ec2-user@1.2.3.4\n'));
      expect(plan.jumps).toEqual([{ alias: '1.2.3.4', host: '1.2.3.4', port: 22, username: 'ec2-user', keyFiles: ['/home/me/.ssh/1.2.3.4.pem'] }]);
      expect(plan.target).not.toHaveProperty('proxyCommand');
   });

   it('runs any other ProxyCommand, tokens expanded, on the first hop only', () => {
      const ssm = 'Host ptl\n HostName i-0f72\n User ec2-user\n' +
         ' ProxyCommand aws ssm start-session --profile p --target %h --document-name AWS-StartSSHSession --parameters portNumber=%p\n';
      expect(planSshTunnel({ sshHost: 'ptl' }, deps(ssm)).target).toMatchObject({
         host: 'i-0f72',
         port: 22,
         username: 'ec2-user',
         proxyCommand: 'aws ssm start-session --profile p --target i-0f72 --document-name AWS-StartSSHSession --parameters portNumber=22'
      });

      // The command of a jump host that isn't the first one is not used, like OpenSSH
      const chain = planSshTunnel({ sshHost: 'db' }, deps('Host db\n ProxyJump a,b\nHost a\n ProxyCommand nc %h %p\nHost b\n ProxyCommand nc %h %p\n'));
      expect(chain.jumps.map(hop => hop.proxyCommand)).toEqual(['nc a 22', undefined]);
   });

   it('refuses to put shell syntax of the connection in a ProxyCommand', () => {
      const proxy = deps('Host *\n ProxyCommand nc --user=%r %h %p\n');
      for (const sshHost of ['x;calc', 'x&calc', 'x$(calc)', 'x`calc`', 'x|calc', 'x calc', '%PATH%', '-oX', 'x"y'])
         expect(() => planSshTunnel({ sshHost }, proxy), sshHost).toThrow(/ProxyCommand/);
      expect(() => planSshTunnel({ sshHost: 'x', sshUser: 'u;calc' }, proxy)).toThrow(/ProxyCommand/);

      // Values the command doesn't use, and commands without a shell of ours, are not checked
      expect(planSshTunnel({ sshHost: 'x', sshUser: 'a b' }, deps('Host *\n ProxyCommand nc %h %p\n')).target.proxyCommand).toBe('nc x 22');
      expect(planSshTunnel({ sshHost: 'x', sshUser: 'DOM\\me' }, proxy).target.proxyCommand).toBe('nc --user=DOM\\me x 22');
   });

   it('leaves the variables of a ProxyCommand to its shell', () => {
      // eslint-disable-next-line no-template-curly-in-string
      expect(planSshTunnel({ sshHost: 'x' }, deps('Host x\n ProxyCommand H=%h; nc ${H} %p %%\n')).target.proxyCommand).toBe('H=x; nc ${H} 22 %');
   });

   it('takes the agent of SSH_AUTH_SOCK or IdentityAgent when it exists, only for encrypted keys with IdentitiesOnly and keys', () => {
      const env = { SSH_AUTH_SOCK: '/run/agent.sock' };
      expect(planSshTunnel({ sshHost: 'x' }, deps('', { env, sockets: ['/run/agent.sock'] })).target.agent).toBe('/run/agent.sock');
      expect(planSshTunnel({ sshHost: 'x' }, deps('', { env })).target.agent).toBeUndefined();
      expect(planSshTunnel({ sshHost: 'x' }, deps('Host x\n IdentityAgent ~/agent\n', { env, sockets: ['/home/me/agent'] })).target.agent)
         .toBe('/home/me/agent');
      expect(planSshTunnel({ sshHost: 'x' }, deps('Host x\n IdentityAgent none\n', { env, sockets: ['/run/agent.sock'] })).target.agent)
         .toBeUndefined();
      expect(planSshTunnel({ sshHost: 'x' }, deps('Host x\n IdentitiesOnly yes\n IdentityFile ~/k\n', { env, sockets: ['/run/agent.sock'] })).target.agentForEncryptedKeys)
         .toBe(true);
      expect(planSshTunnel({ sshHost: 'x' }, deps('', { platform: 'win32', sockets: ['\\\\.\\pipe\\openssh-ssh-agent'] })).target.agent)
         .toBe('\\\\.\\pipe\\openssh-ssh-agent');
   });

   it('detects encrypted keys', () => {
      expect(isEncryptedKey(PLAIN_KEY)).toBe(false);
      expect(isEncryptedKey(ENCRYPTED_KEY)).toBe(true);
      expect(isEncryptedKey(Buffer.from('-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n'))).toBe(true);
      expect(isEncryptedKey(Buffer.from('-----BEGIN RSA PRIVATE KEY-----\nMIIE\n'))).toBe(false);
   });

   it('tries the password, then the keys that can be read, then the agent', () => {
      const d = deps('', { keys: { '/k1': PLAIN_KEY, '/k3': ENCRYPTED_KEY } });
      const hop = { alias: 'x', host: 'x', port: 22, username: 'u', keyFiles: ['/k1', '/k2', '/k3'], agent: '/sock' };

      expect(hopAuthMethods(hop, { password: 'pw' }, d)).toEqual([
         { type: 'password', username: 'u', password: 'pw' },
         { type: 'publickey', username: 'u', key: PLAIN_KEY },
         { type: 'agent', username: 'u', agent: '/sock' }
      ]);
      expect(hopAuthMethods(hop, { passphrase: 'secret' }, d).map(m => m.type)).toEqual(['publickey', 'publickey', 'agent']);
   });

   it('with IdentitiesOnly uses the agent only for the keys that need a passphrase', () => {
      const config = 'Host x\n IdentitiesOnly yes\n IdentityFile ~/k\n';
      const extra = { env: { SSH_AUTH_SOCK: '/run/agent.sock' }, sockets: ['/run/agent.sock'] };
      const types = (key: Buffer) => {
         const d = deps(config, { ...extra, keys: { '/home/me/k': key } });
         return {
            methods: sshParamsFromConfig({ sshHost: 'x' }, undefined, d).authHandler.map(m => m.type),
            agent: previewSshHost({ sshHost: 'x' }, d).agent
         };
      };
      expect(types(ENCRYPTED_KEY)).toEqual({ methods: ['agent'], agent: true });
      expect(types(PLAIN_KEY)).toEqual({ methods: ['publickey'], agent: false });
   });

   it('says why it cannot authenticate', () => {
      const hop = { alias: 'x', host: 'x', port: 22, username: 'u', keyFiles: ['/enc'] };
      expect(() => hopAuthMethods(hop, {}, deps('', { keys: { '/enc': ENCRYPTED_KEY } }))).toThrow(/passphrase of \/enc/);
      expect(() => hopAuthMethods({ ...hop, keyFiles: [] }, {}, deps(''))).toThrow(/enter a password or a private key/);
      expect(() => hopAuthMethods({ ...hop, keyFiles: [] }, {}, deps(''), true)).toThrow(/jump host x: add a key/);
   });

   it('builds the tunnel params with the jump hosts', () => {
      const d = deps(CONFIG, { keys: { '/home/me/.ssh/db_key': PLAIN_KEY, '/home/me/.ssh/id_ed25519': PLAIN_KEY } });
      const params = sshParamsFromConfig({ sshHost: 'db', sshPass: 'pw', sshPassphrase: '' }, 60000, d);

      expect(params).toMatchObject({
         host: 'db.internal',
         port: 2201,
         username: 'dbadmin',
         password: '',
         keepaliveInterval: 60000,
         authHandler: [
            { type: 'password', username: 'dbadmin', password: 'pw' },
            { type: 'publickey', username: 'dbadmin', key: PLAIN_KEY }
         ],
         jumps: [
            { host: 'edge.example.com', username: 'me', authHandler: [{ type: 'publickey', username: 'me' }] },
            { host: 'bastion.example.com', username: 'jump', keepaliveInterval: 60000 }
         ]
      });
      expect(params).not.toHaveProperty('privateKey');
   });

   it('previews what an alias resolves to', () => {
      const d = deps(CONFIG, { keys: { '/home/me/.ssh/db_key': PLAIN_KEY } });
      expect(previewSshHost({ sshHost: 'db' }, d)).toEqual({
         target: 'dbadmin@db.internal:2201',
         user: 'dbadmin',
         port: 2201,
         jumps: ['me@edge.example.com:22', 'jump@bastion.example.com:22'],
         keyFiles: ['/home/me/.ssh/db_key'],
         agent: false,
         proxyCommand: null
      });
      expect(previewSshHost({ sshHost: 'x' }, deps('Host x\n ProxyCommand /usr/local/bin/aws ssm start-session --target %h\n')).proxyCommand)
         .toBe('aws ssm start-session');
   });

   it('is used by buildClientParams only for connections that read the config', () => {
      const base = {
         uid: 'c1',
         client: 'mysql' as const,
         host: 'db',
         port: 3306,
         user: 'u',
         password: 'p',
         ask: false,
         readonly: false,
         singleConnectionMode: false,
         ssl: false,
         untrustedConnection: false,
         ssh: true,
         sshHost: 'db',
         sshUser: '',
         sshPass: 'pw',
         sshPort: 22
      };
      const loadDeps = vi.fn(() => deps(CONFIG, { keys: { '/home/me/.ssh/id_rsa': PLAIN_KEY } }));

      expect(buildClientParams(base, undefined, loadDeps).ssh).toMatchObject({ host: 'db', port: 22, password: 'pw' });
      expect(loadDeps).not.toHaveBeenCalled();

      expect(buildClientParams({ ...base, sshUseConfig: true, sshPort: null }, undefined, loadDeps).ssh)
         .toMatchObject({ host: 'db.internal', port: 2201, username: 'dbadmin' });
   });
});

describe('SshTunnel with jump hosts', () => {
   it('connects through the hops, each one checked against the known hosts', async () => {
      let configs: Record<string, unknown>[] = [];
      const client: SshClient = { addTunnel: vi.fn(async () => ({ localPort: 40001 })), closeTunnel: vi.fn(), close: vi.fn() };
      const factory = vi.fn(config => {
         configs = config;
         return client;
      });
      const verifier = vi.fn<HostKeyVerifier>(async () => true);
      const tunnel = new SshTunnel({
         host: 'db.internal',
         port: 2201,
         username: 'dbadmin',
         password: '',
         jumps: [{ host: 'bastion', port: 22, username: 'jump', password: '' }]
      }, factory, verifier);

      expect(await tunnel.open('127.0.0.1', 3306)).toBe(40001);
      expect(configs).toHaveLength(2);
      expect(configs[0]).toMatchObject({ host: 'bastion', hoppingTool: 'native' });
      expect(configs[0]).not.toHaveProperty('password');
      expect(configs[1]).toMatchObject({ host: 'db.internal' });
      expect(configs[1]).not.toHaveProperty('hoppingTool');
      expect(configs[1]).not.toHaveProperty('jumps');

      const key = Buffer.from('key');
      await new Promise<void>(resolve => (configs[0].hostVerifier as (k: Buffer, cb: () => void) => void)(key, resolve));
      await new Promise<void>(resolve => (configs[1].hostVerifier as (k: Buffer, cb: () => void) => void)(key, resolve));
      expect(verifier.mock.calls.map(([host, port]) => `${host}:${port}`)).toEqual(['bastion:22', 'db.internal:2201']);
   });
});

describe('SshTunnel through different jump hosts', () => {
   it('never shares the connection of the same address behind different jump hosts', async () => {
      const ids: string[] = [];
      const client: SshClient = { addTunnel: vi.fn(async () => ({ localPort: 40003 })), closeTunnel: vi.fn(), close: vi.fn() };
      const factory = (configs: unknown) => {
         ids.push((configs as { uniqueId?: string }[])[1].uniqueId);
         return client;
      };
      for (const bastion of ['staging', 'prod', 'prod']) {
         await new SshTunnel({
            host: '10.0.0.5',
            port: 22,
            username: 'u',
            password: '',
            jumps: [{ host: bastion, port: 22, username: 'u', password: '' }]
         }, factory, null).open('127.0.0.1', 3306);
      }
      expect(ids[0]).toBeTruthy();
      expect(ids[0]).not.toBe(ids[1]);
      expect(ids[1]).toBe(ids[2]);
   });
});

describe('ProxyCommand', () => {
   /** A command that answers like a server: it prefixes what it reads */
   const echoCommand = `"${process.execPath}" -e "process.stdin.on('data', d => process.stdout.write('echo:' + d))"`;

   const roundTrip = (port: number, text: string) => new Promise<string>((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => socket.write(text));
      socket.once('data', data => {
         socket.destroy();
         resolve(data.toString());
      });
      socket.once('error', reject);
   });

   it('carries each connection to the local port over a new run of the command', async () => {
      const spawned: string[] = [];
      const bridge = new ProxyCommandBridge(echoCommand, command => {
         spawned.push(command);
         return defaultProxySpawn(command);
      });
      const port = await bridge.start();
      try {
         expect(await roundTrip(port, 'one')).toBe('echo:one');
         expect(await roundTrip(port, 'two')).toBe('echo:two');
         expect(spawned).toHaveLength(2);
      }
      finally {
         bridge.close();
      }
   });

   it('tells at once when the command fails without answering', async () => {
      const bridge = new ProxyCommandBridge(`"${process.execPath}" -e "console.error('Token has expired'); process.exit(255)"`);
      const failed = new Promise<string>(resolve => bridge.onFailure(resolve));
      const port = await bridge.start();
      try {
         net.connect(port, '127.0.0.1').on('error', (): void => undefined);
         expect(await failed).toBe('Token has expired');
      }
      finally {
         bridge.close();
      }
   });

   it('keeps what the command printed on its standard error', async () => {
      const bridge = new ProxyCommandBridge(`"${process.execPath}" -e "console.error('The SSO session has expired'); process.exit(255)"`);
      const port = await bridge.start();
      try {
         await new Promise<void>(resolve => {
            const socket = net.connect(port, '127.0.0.1');
            socket.on('close', () => resolve());
            socket.on('error', (): void => undefined);
         });
         await vi.waitFor(() => expect(bridge.failure).toBe('The SSO session has expired'));
      }
      finally {
         bridge.close();
      }
   });

   it('connects the first hop to the bridge, checks its key under the real host and stops the command on close', async () => {
      let configs: Record<string, unknown> = {};
      const client: SshClient = { addTunnel: vi.fn(async () => ({ localPort: 40002 })), closeTunnel: vi.fn(), close: vi.fn() };
      const bridge = { start: vi.fn(async () => 50123), close: vi.fn(), failure: '', onFailure: vi.fn() };
      const bridgeFactory = vi.fn(() => bridge);
      const verifier = vi.fn<HostKeyVerifier>(async () => true);
      const tunnel = new SshTunnel(
         { host: 'i-0f72', port: 22, username: 'ec2-user', proxyCommand: 'aws ssm start-session --target i-0f72' },
         config => {
            configs = config as Record<string, unknown>;
            return client;
         },
         verifier,
         bridgeFactory
      );

      await tunnel.open('127.0.0.1', 3306);
      expect(bridgeFactory).toHaveBeenCalledWith('aws ssm start-session --target i-0f72');
      expect(configs).toMatchObject({ host: '127.0.0.1', port: 50123, username: 'ec2-user' });
      expect(configs).not.toHaveProperty('proxyCommand');
      await new Promise<void>(resolve => (configs.hostVerifier as (k: Buffer, cb: () => void) => void)(Buffer.from('k'), resolve));
      expect(verifier).toHaveBeenCalledWith('i-0f72', 22, expect.any(Buffer));

      tunnel.close();
      expect(bridge.close).toHaveBeenCalled();
   });

   it('reports the error of the command when the connection fails', async () => {
      const client: SshClient = {
         addTunnel: vi.fn(async () => {
            throw new Error('Connection lost before handshake');
         }),
         closeTunnel: vi.fn(),
         close: vi.fn()
      };
      const bridge = { start: vi.fn(async () => 50124), close: vi.fn(), failure: 'Error when retrieving token from sso: Token has expired', onFailure: vi.fn() };
      const tunnel = new SshTunnel({ host: 'i-1', username: 'u', proxyCommand: 'aws ssm' }, () => client, null, () => bridge);

      await expect(tunnel.open('127.0.0.1', 1)).rejects.toThrow('ProxyCommand failed: Error when retrieving token from sso: Token has expired');
      expect(bridge.close).toHaveBeenCalled();
   });
});
