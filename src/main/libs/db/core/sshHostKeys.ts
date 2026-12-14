import { SshHostKeyInfo, SshHostKeyRequest } from 'common/interfaces/antares';
import { createHash, randomUUID } from 'crypto';

/*
 * Host keys of the SSH servers used for tunnels (trust on first use, like OpenSSH's known_hosts).
 * No Electron here: main registers the store and the prompt, worker threads never open tunnels.
 */

export type HostKeyInfo = SshHostKeyInfo;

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

interface PendingAnswer {
   resolve (trusted: boolean): void;
   timer: ReturnType<typeof setTimeout>;
}

export const HOST_KEY_ANSWER_TIMEOUT = 5 * 60000;

/**
 * The prompt of the verifier, answered by the renderer (localized dialog): `send` delivers the request
 * (false if there is no window to ask), `respond` takes the answer. No answer in time is a refusal,
 * and `onExpire` lets the renderer drop the dialog.
 */
export function createHostKeyPromptBridge ({ send, onExpire, timeoutMs = HOST_KEY_ANSWER_TIMEOUT }: {
   send: (request: SshHostKeyRequest) => boolean;
   onExpire?: (requestId: string) => void;
   timeoutMs?: number;
}) {
   const pending = new Map<string, PendingAnswer>();

   const settle = (requestId: string, trusted: boolean) => {
      const entry = pending.get(requestId);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(requestId);
      entry.resolve(trusted);
   };

   const ask: HostKeyPrompt = info => new Promise<boolean>(resolve => {
      const requestId = randomUUID();
      const timer = setTimeout(() => {
         settle(requestId, false);
         onExpire?.(requestId);
      }, timeoutMs);
      pending.set(requestId, { resolve, timer });
      let sent = false;
      try {
         sent = send({ requestId, ...info });
      }
      catch (_) {}
      if (!sent) settle(requestId, false);
   });

   return {
      ask,
      /** Only an explicit true trusts the key */
      respond: (requestId: string, trusted: unknown) => settle(requestId, trusted === true)
   };
}

let registered: HostKeyVerifier | null = null;

/** Set by main at startup; without it tunnels accept any host key (tests, tools) */
export const setHostKeyVerifier = (verifier: HostKeyVerifier | null) => {
   registered = verifier;
};

export const getHostKeyVerifier = () => registered;
