import { createHash } from 'crypto';

/*
 * Host keys of the SSH servers used for tunnels (trust on first use, like OpenSSH's known_hosts).
 * No Electron here: main registers the store and the prompt, worker threads never open tunnels.
 */

export interface HostKeyInfo {
   host: string;
   port: number;
   /** e.g. ssh-ed25519 */
   keyType: string;
   /** SHA256:<base64>, as OpenSSH prints it */
   fingerprint: string;
   /** Fingerprint trusted before, when the server now shows a different key */
   previous: string | null;
}

export interface HostKeyStore {
   get (id: string): string | undefined;
   set (id: string, fingerprint: string): void;
}

/** Asks the user whether to trust the key: true to trust (and save) it */
export type HostKeyPrompt = (info: HostKeyInfo) => Promise<boolean>;

/** Resolves true if the key of host:port is trusted */
export type HostKeyVerifier = (host: string, port: number, key: Buffer) => Promise<boolean>;

export const hostKeyId = (host: string, port: number) => `[${host.toLowerCase()}]:${port}`;

export const keyFingerprint = (key: Buffer) =>
   'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');

/** Algorithm name at the start of the public key blob (string: uint32 length + ASCII) */
export const keyTypeOf = (key: Buffer) => {
   try {
      const length = key.readUInt32BE(0);
      const type = key.subarray(4, 4 + length).toString('ascii');
      return /^[\w@.-]+$/.test(type) ? type : 'unknown';
   }
   catch (_) {
      return 'unknown';
   }
};

/**
 * Known keys pass at once; an unknown or changed key asks the user once even when several
 * connections verify it at the same time (retries after a refusal are stopped by SshTunnel)
 */
export function createHostKeyVerifier ({ store, ask }: { store: HostKeyStore; ask: HostKeyPrompt }): HostKeyVerifier {
   const pending = new Map<string, Promise<boolean>>();

   return (host, port, key) => {
      const id = hostKeyId(host, port);
      const fingerprint = keyFingerprint(key);
      const known = store.get(id);
      if (known === fingerprint) return Promise.resolve(true);

      const decision = `${id} ${fingerprint}`;

      if (!pending.has(decision)) {
         // Always asynchronous: the entry is in `pending` before the prompt can settle
         const asking = Promise.resolve()
            .then(() => ask({ host, port, keyType: keyTypeOf(key), fingerprint, previous: known ?? null }))
            .then(trusted => {
               if (trusted) store.set(id, fingerprint);
               return trusted;
            })
            .finally(() => pending.delete(decision));
         pending.set(decision, asking);
      }
      return pending.get(decision);
   };
}

let registered: HostKeyVerifier | null = null;

/** Set by main at startup; without it tunnels accept any host key (tests, tools) */
export const setHostKeyVerifier = (verifier: HostKeyVerifier | null) => {
   registered = verifier;
};

export const getHostKeyVerifier = () => registered;
