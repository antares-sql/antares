import { SshHostKeyRequest } from 'common/interfaces/antares';
import { createHash } from 'crypto';
import { describe, expect, it, vi } from 'vitest';

import {
   createHostKeyPromptBridge,
   createHostKeyVerifier,
   hostKeyId,
   HostKeyInfo,
   keyFingerprint,
   keyTypeOf
} from '../../../src/main/libs/db/core/sshHostKeys';
import { SshClient, SshTunnel } from '../../../src/main/libs/db/core/SshTunnel';

/** A public key blob as servers send it: string algorithm name + key data */
const keyBlob = (type: string, data: string) => {
   const name = Buffer.from(type, 'ascii');
   const length = Buffer.alloc(4);
   length.writeUInt32BE(name.length);
   return Buffer.concat([length, name, Buffer.from(data)]);
};

const keyA = keyBlob('ssh-ed25519', 'key-a');
const keyB = keyBlob('ssh-ed25519', 'key-b');

const memoryStore = (entries: Record<string, string> = {}) => ({
   entries,
   get: (id: string) => entries[id],
   set: vi.fn((id: string, fingerprint: string) => {
      entries[id] = fingerprint;
   })
});

describe('host key helpers', () => {
   it('prints fingerprints like OpenSSH (SHA256, base64 without padding)', () => {
      const expected = createHash('sha256').update(keyA).digest('base64').replace(/=+$/, '');
      expect(keyFingerprint(keyA)).toBe(`SHA256:${expected}`);
   });

   it('reads the key algorithm from the blob', () => {
      expect(keyTypeOf(keyA)).toBe('ssh-ed25519');
      expect(keyTypeOf(Buffer.from([0, 0]))).toBe('unknown');
   });

   it('identifies servers by host and port, case-insensitively', () => {
      expect(hostKeyId('Bastion.Example.com', 22)).toBe('[bastion.example.com]:22');
   });
});

describe('createHostKeyVerifier', () => {
   it('trusts a known key without asking', async () => {
      const ask = vi.fn();
      const verify = createHostKeyVerifier({ store: memoryStore({ '[h]:22': keyFingerprint(keyA) }), ask });
      await expect(verify('h', 22, keyA)).resolves.toBe(true);
      expect(ask).not.toHaveBeenCalled();
   });

   it('asks for an unknown key and saves it when trusted', async () => {
      const store = memoryStore();
      const ask = vi.fn(async () => true);
      const verify = createHostKeyVerifier({ store, ask });

      await expect(verify('h', 2222, keyA)).resolves.toBe(true);
      expect(ask).toHaveBeenCalledWith({ host: 'h', port: 2222, keyType: 'ssh-ed25519', fingerprint: keyFingerprint(keyA), previous: null });
      expect(store.entries['[h]:2222']).toBe(keyFingerprint(keyA));

      await verify('h', 2222, keyA);
      expect(ask).toHaveBeenCalledTimes(1);
   });

   it('asks once for verifications running at the same time', async () => {
      let answer: (trusted: boolean) => void;
      const ask = vi.fn(() => new Promise<boolean>(resolve => {
         answer = resolve;
      }));
      const verify = createHostKeyVerifier({ store: memoryStore(), ask });

      const results = Promise.all([verify('h', 22, keyA), verify('h', 22, keyA)]);
      await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
      answer(true);
      await expect(results).resolves.toEqual([true, true]);
   });

   it('reports a changed key with the trusted one and replaces it only if trusted', async () => {
      const store = memoryStore({ '[h]:22': keyFingerprint(keyA) });
      const infos: HostKeyInfo[] = [];
      const answers = [false, true];
      const verify = createHostKeyVerifier({
         store,
         ask: async info => {
            infos.push(info);
            return answers.shift();
         }
      });

      await expect(verify('h', 22, keyB)).resolves.toBe(false);
      expect(infos[0].previous).toBe(keyFingerprint(keyA));
      expect(store.entries['[h]:22']).toBe(keyFingerprint(keyA));

      await expect(verify('h', 22, keyB)).resolves.toBe(true);
      expect(store.entries['[h]:22']).toBe(keyFingerprint(keyB));
   });

   it('does not stay pending when the prompt fails', async () => {
      const ask = vi.fn(() => {
         throw new Error('no window');
      });
      const verify = createHostKeyVerifier({ store: memoryStore(), ask });
      await expect(verify('h', 22, keyA)).rejects.toThrow('no window');
      await expect(verify('h', 22, keyA)).rejects.toThrow('no window');
      expect(ask).toHaveBeenCalledTimes(2);
   });
});

describe('createHostKeyPromptBridge', () => {
   const info: HostKeyInfo = { host: 'h', port: 22, keyType: 'ssh-ed25519', fingerprint: 'SHA256:x', previous: null };
   /** A renderer that receives every request */
   const sender = () => vi.fn((request: SshHostKeyRequest) => !!request.requestId);

   it('sends the request to the renderer and resolves with its answer', async () => {
      const send = sender();
      const bridge = createHostKeyPromptBridge({ send });
      const answer = bridge.ask(info);

      const request = send.mock.calls[0][0];
      expect(request).toMatchObject(info);
      bridge.respond(request.requestId, true);
      await expect(answer).resolves.toBe(true);
   });

   it('trusts only an explicit true', async () => {
      const send = sender();
      const bridge = createHostKeyPromptBridge({ send });
      const answer = bridge.ask(info);
      bridge.respond(send.mock.calls[0][0].requestId, 'yes');
      await expect(answer).resolves.toBe(false);
   });

   it('refuses when there is no window to ask', async () => {
      await expect(createHostKeyPromptBridge({ send: () => false }).ask(info)).resolves.toBe(false);
      await expect(createHostKeyPromptBridge({ send: () => {
         throw new Error('destroyed');
      } }).ask(info)).resolves.toBe(false);
   });

   it('refuses without an answer in time and tells the renderer to drop the dialog', async () => {
      vi.useFakeTimers();
      try {
         const send = sender();
         const onExpire = vi.fn();
         const bridge = createHostKeyPromptBridge({ send, onExpire, timeoutMs: 1000 });
         const answer = bridge.ask(info);

         vi.advanceTimersByTime(1000);
         await expect(answer).resolves.toBe(false);
         const { requestId } = send.mock.calls[0][0];
         expect(onExpire).toHaveBeenCalledWith(requestId);
         // A late answer changes nothing
         bridge.respond(requestId, true);
      }
      finally {
         vi.useRealTimers();
      }
   });
});

describe('SshTunnel host key verification', () => {
   /** An SSH client that runs the hostVerifier of its config before opening the tunnel, as ssh2 does in the handshake */
   const verifyingSsh = (key: Buffer) => {
      const client: SshClient & { config?: Record<string, unknown> } = {
         addTunnel: vi.fn(async () => {
            const hostVerifier = client.config.hostVerifier as ((k: Buffer, verify: (ok: boolean) => void) => void) | undefined;
            if (hostVerifier) {
               const trusted = await new Promise<boolean>(resolve => hostVerifier(key, resolve));
               // ssh2-promise retries a refused handshake before failing: never within the test
               if (!trusted) await new Promise(() => undefined);
            }
            return { localPort: 40000 };
         }),
         closeTunnel: vi.fn(),
         close: vi.fn()
      };
      const factory = vi.fn(config => {
         client.config = config;
         return client;
      });
      return { client, factory };
   };

   it('opens the tunnel when the key is trusted', async () => {
      const { factory } = verifyingSsh(keyA);
      const verifier = vi.fn(async () => true);
      const tunnel = new SshTunnel({ host: 'bastion', port: 2222, username: 'u' }, factory, verifier);

      await expect(tunnel.open('db', 3306)).resolves.toBe(40000);
      expect(verifier).toHaveBeenCalledWith('bastion', 2222, keyA);
   });

   it('fails at once when the key is refused, without waiting for the retries', async () => {
      const { client, factory } = verifyingSsh(keyA);
      const tunnel = new SshTunnel({ host: 'bastion', username: 'u' }, factory, async () => false);

      await expect(tunnel.open('db', 3306)).rejects.toThrow('The SSH host key of bastion:22 is not trusted');
      expect(client.close).toHaveBeenCalled();
      expect(tunnel.isOpen).toBe(false);
   });

   it('refuses the retries of a refused handshake without asking again', async () => {
      const { client, factory } = verifyingSsh(keyA);
      const verifier = vi.fn(async () => false);
      const tunnel = new SshTunnel({ host: 'bastion' }, factory, verifier);
      await expect(tunnel.open('db', 1)).rejects.toThrow('is not trusted');

      // ssh2-promise reconnects with the same config, so with the same hostVerifier
      const hostVerifier = client.config.hostVerifier as (k: Buffer, verify: (ok: boolean) => void) => void;
      const retry = await new Promise<boolean>(resolve => hostVerifier(keyA, resolve));
      expect(retry).toBe(false);
      expect(verifier).toHaveBeenCalledTimes(1);
   });

   it('asks again on a new opening after a refusal', async () => {
      const { factory } = verifyingSsh(keyA);
      const answers = [false, true];
      const verifier = vi.fn(async () => answers.shift());
      const tunnel = new SshTunnel({ host: 'bastion' }, factory, verifier);

      await expect(tunnel.open('db', 1)).rejects.toThrow('is not trusted');
      await expect(tunnel.open('db', 1)).resolves.toBe(40000);
      expect(verifier).toHaveBeenCalledTimes(2);
   });

   it('accepts any key without a verifier (tests, worker threads)', async () => {
      const { client, factory } = verifyingSsh(keyA);
      await expect(new SshTunnel({ host: 'bastion' }, factory, null).open('db', 1)).resolves.toBe(40000);
      expect(client.config).not.toHaveProperty('hostVerifier');
   });
});
