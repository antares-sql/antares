import { client, ClientConnection, ndJsonStream, NewSessionRequest, PROTOCOL_VERSION, SessionNotification } from '@agentclientprotocol/sdk';
import { AiAgentConfig, AiModelState, AiPromptBlock } from 'common/interfaces/ai';
import { launchArgs, presetFor } from 'common/libs/aiAgentPresets';
import { Readable, Writable } from 'stream';

import { AiError } from '../AiError';
import { McpSessionContext } from '../mcp/antaresMcpServer';
import { McpEndpoint, startMcpHttpHost, toAcpMcpServer } from '../mcp/mcpHttpHost';
import { AgentProcess, spawnAgent } from './agentProcess';
import { hostAgentConfig, isFlatpak } from './flatpakHost';
import { ModelConfig, modelConfigOf } from './modelOptions';
import { decidePermission } from './permissionPolicy';
import { toAcpPrompt } from './promptBlocks';

/*
 * The only code that speaks the Agent Client Protocol: Antares is the client,
 * the user's agent CLI is the agent (child process, JSON-RPC on stdio).
 */

const AUTH_REQUIRED = -32000;

/** Time allowed for the exit event of an agent whose connection has closed */
const EXIT_GRACE_MS = 2000;

export interface AcpSessionOptions {
   agent: AiAgentConfig;
   mcp: McpSessionContext;
   /** Absolute working directory given to the agent */
   cwd: string;
   onUpdate (update: SessionNotification['update']): void;
   /** The models of the session, when known and at every change */
   onModels? (models: AiModelState): void;
   /** Time allowed for `initialize` (default 30 s) */
   initTimeoutMs?: number;
}

/** Rejects with `onTimeout()` if `promise` doesn't settle within `ms` */
function withTimeout<T> (promise: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
   let timer: NodeJS.Timeout;
   return Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
         timer = setTimeout(() => reject(onTimeout()), ms);
      })
   ]).finally(() => clearTimeout(timer));
}

const errorCode = (err: unknown) => (err as { code?: number })?.code;

export interface AgentInfo {
   name: string | null;
   version: string | null;
   mcpHttp: boolean;
   /** Accepts `resource` content blocks in prompts */
   embeddedContext: boolean;
}

export class AcpSession {
   private endedError: AiError | null = null;
   private endedCallbacks: ((err?: AiError) => void)[] = [];
   private stopping: Promise<void> | null = null;
   private sessionId: string | null = null;
   /** What the agent declared in `initialize` */
   agentInfo: AgentInfo | null = null;
   private readonly proc: AgentProcess;
   private readonly connection: ClientConnection;
   private readonly exited: Promise<void>;
   private endpoint: McpEndpoint | null = null;
   private modelConfig: ModelConfig | null = null;
   private onModels: AcpSessionOptions['onModels'];

   private constructor (proc: AgentProcess, connection: ClientConnection) {
      this.proc = proc;
      this.connection = connection;
      this.exited = new Promise(resolve => {
         proc.onExit(() => {
            this.handleExit();
            resolve();
         });
      });
   }

   get pid () {
      return this.proc.pid;
   }

   get mcpUrl () {
      return this.endpoint?.url;
   }

   static async start (opts: AcpSessionOptions): Promise<AcpSession> {
      // A preset known to run native tools unasked is never started (the settings show it disabled)
      const unsafe = presetFor(opts.agent)?.unsafe;
      if (unsafe) throw new AiError('agent-unsafe', `${opts.agent.name} is not available: ${unsafe}`);

      // Strict confinement: no access to the host's binaries (and Node), nor to hidden folders in home
      if (process.env.SNAP)
         throw new AiError('agent-snap', `${opts.agent.name} cannot run in the Snap version of Antares`);

      const launch = { ...opts.agent, args: launchArgs(opts.agent) };
      const proc = spawnAgent(isFlatpak() ? await hostAgentConfig(launch) : launch);
      let session: AcpSession | null = null;

      const app = client({ name: 'antares' })
         .onNotification('session/update', ({ params }) => {
            if (!session || params.sessionId !== session.sessionId) return;
            if (params.update.sessionUpdate === 'config_option_update') session.setModelConfig(modelConfigOf(params.update.configOptions));
            opts.onUpdate(params.update);
         })
         .onRequest('session/request_permission', ({ params }) => decidePermission(params));
      // fs/* and terminal/* are not handled: the SDK answers "method not found"

      const connection = app.connect(ndJsonStream(
         Writable.toWeb(proc.stdin) as unknown as WritableStream<Uint8Array>,
         Readable.toWeb(proc.stdout) as unknown as ReadableStream<Uint8Array>
      ));
      session = new AcpSession(proc, connection);
      session.onModels = opts.onModels;

      try {
         const exited = new Promise<never>((_resolve, reject) => {
            proc.onExit(() => reject(session.exitError()));
         });
         exited.catch((): void => undefined);

         const init = await withTimeout(
            Promise.race([connection.agent.request('initialize', {
               protocolVersion: PROTOCOL_VERSION,
               clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
               clientInfo: { name: 'antares', version: '1' }
            }), exited]),
            opts.initTimeoutMs ?? 30000,
            () => new AiError('agent-init-timeout', `${opts.agent.name} did not answer initialize in time`, proc.pid)
         );

         session.agentInfo = {
            name: init.agentInfo?.name ?? null,
            version: init.agentInfo?.version ?? null,
            mcpHttp: !!init.agentCapabilities?.mcpCapabilities?.http,
            embeddedContext: !!init.agentCapabilities?.promptCapabilities?.embeddedContext
         };

         if (!session.agentInfo.mcpHttp)
            throw new AiError('mcp-http-unsupported', `${opts.agent.name} does not support MCP servers over HTTP`, proc.pid);

         session.endpoint = await startMcpHttpHost(opts.mcp);

         try {
            const meta = presetFor(opts.agent)?.newSessionMeta;
            const newSession: NewSessionRequest = { cwd: opts.cwd, mcpServers: [toAcpMcpServer(session.endpoint)], ...(meta ? { _meta: meta } : {}) };
            const created = await Promise.race([connection.agent.request('session/new', newSession), exited]);
            session.sessionId = created.sessionId;
            session.setModelConfig(modelConfigOf(created.configOptions));
         }
         catch (err) {
            if (errorCode(err) === AUTH_REQUIRED) {
               throw new AiError('agent-auth-required',
                  `${opts.agent.name} requires authentication: log in from its command line first.\n${proc.stderrTail()}`.trim(), proc.pid);
            }
            throw err;
         }

         // The model last chosen for this agent
         if (opts.agent.model) await session.setModel(opts.agent.model).catch((): void => undefined);
         return session;
      }
      catch (startErr) {
         // Before stop(), which would hide that the agent ended by itself
         const err = await session.endedErrorOr(startErr);
         await session.stop();
         if (err instanceof AiError) throw err;
         throw new AiError('agent-protocol', `${opts.agent.name}: ${(err as Error)?.message ?? err}`, proc.pid);
      }
   }

   private exitError () {
      return new AiError('agent-exited', `The agent process exited.\n${this.proc.stderrTail()}`.trim(), this.proc.pid);
   }

   /**
    * The exit of the agent if that's why a request failed, otherwise `err`.
    * When an agent dies, its stdout ends (closing the connection) before or after the exit event.
    */
   private async endedErrorOr (err: unknown) {
      if (err instanceof AiError) return err;
      if (this.connection.signal.aborted && !this.endedError && !this.stopping) {
         let timer: NodeJS.Timeout;
         await Promise.race([
            this.exited,
            new Promise<void>(resolve => {
               timer = setTimeout(resolve, EXIT_GRACE_MS);
            })
         ]);
         clearTimeout(timer);
      }
      return this.endedError ?? err;
   }

   private handleExit () {
      if (this.stopping) return;
      this.endedError = this.exitError();
      this.connection.close(this.endedError);
      for (const cb of this.endedCallbacks) cb(this.endedError);
      this.stop().catch((): void => undefined);
   }

   /** Models declared by the agent (config option of category `model`), null if it declares none */
   get models (): AiModelState | null {
      return this.modelConfig?.state ?? null;
   }

   private setModelConfig (config: ModelConfig | null) {
      this.modelConfig = config;
      if (config) this.onModels?.(config.state);
   }

   /** Switches the model of the session; ignored if the agent doesn't offer it */
   async setModel (model: string) {
      const config = this.modelConfig;
      if (!config || !this.sessionId || config.state.current === model || !config.state.options.some(o => o.id === model)) return;
      try {
         const { configOptions } = await this.connection.agent.request('session/set_config_option', { sessionId: this.sessionId, configId: config.configId, value: model });
         this.setModelConfig(modelConfigOf(configOptions) ?? { ...config, state: { ...config.state, current: model } });
      }
      catch (err) {
         throw await this.endedErrorOr(err);
      }
   }

   /** Called once if the agent ends by itself (crash, exit), not after stop() */
   onEnded (cb: (err?: AiError) => void) {
      this.endedCallbacks.push(cb);
   }

   /** A string is sent as one text block */
   async prompt (prompt: string | AiPromptBlock[]): Promise<{ stopReason: string }> {
      if (this.endedError) throw this.endedError;
      try {
         const { stopReason } = await this.connection.agent.request('session/prompt', {
            sessionId: this.sessionId,
            prompt: toAcpPrompt(typeof prompt === 'string' ? [{ type: 'text', text: prompt }] : prompt, { embeddedContext: this.agentInfo?.embeddedContext })
         });
         return { stopReason };
      }
      catch (requestErr) {
         const err = await this.endedErrorOr(requestErr);
         if (err instanceof AiError) throw err;
         // JSON-RPC errors carry the detail in `data` (the message alone is often just "Internal error")
         const data = (err as { data?: unknown })?.data;
         const detail = data ? `: ${JSON.stringify(data).slice(0, 1000)}` : '';
         throw new AiError('agent-protocol', `${String((err as Error)?.message ?? err)}${detail}`, this.proc.pid);
      }
   }

   async cancel () {
      if (!this.sessionId || this.endedError || this.stopping) return;
      await this.connection.agent.notify('session/cancel', { sessionId: this.sessionId });
   }

   /** Kills the agent and closes the MCP host; idempotent */
   stop (): Promise<void> {
      if (!this.stopping) {
         this.stopping = (async () => {
            this.connection.close();
            await Promise.all([
               this.proc.kill(),
               this.endpoint?.close()
            ]);
         })();
      }
      return this.stopping;
   }
}
