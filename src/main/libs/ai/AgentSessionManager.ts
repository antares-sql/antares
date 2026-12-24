import { AiAgentConfig, AiPromptBlock, AiSessionEvent } from 'common/interfaces/ai';
import * as antares from 'common/interfaces/antares';
import { isAiEnabled, resolveAiPolicy } from 'common/libs/aiPolicy';
import * as fs from 'fs';
import * as path from 'path';

import { DatabaseClient, hasCapability } from '../db/core/contracts';
import { AcpSessionOptions } from './acp/acpSession';
import { agentTmpRoot } from './acp/flatpakHost';
import { AiError } from './AiError';
import { McpSessionContext } from './mcp/antaresMcpServer';
import { HelpEnvironment } from './mcp/help';
import { clientStructureReader } from './mcp/structureReader';
import { AgentSession, startAgentSession } from './startAgentSession';
import { TabBridge } from './tabBridge';

type SessionLike = Pick<AgentSession, 'prompt' | 'cancel' | 'stop' | 'onEnded'> & Partial<Pick<AgentSession, 'setModel'>>;

export interface AgentSessionManagerDeps {
   connections: Record<string, DatabaseClient>;
   emit (event: AiSessionEvent): void;
   /** Global AI setting (`ai_enabled`), read at every prompt */
   isEnabled (): boolean;
   /** Bridge to the query tabs in the renderer (tab tools) */
   tabs?: TabBridge;
   /** The running app, for the help tool */
   help?: HelpEnvironment;
   startSession? (opts: AcpSessionOptions): Promise<SessionLike>;
   /** Working directory given to the agent: an empty temp folder, never the user's home or the app folder */
   cwdFor? (workspaceUid: string): string;
}

export interface AiPromptParams {
   workspaceUid: string;
   agent: AiAgentConfig;
   connection: antares.ConnectionParams;
   schema: string | null;
   prompt: AiPromptBlock[];
}

interface Entry {
   agentId: string;
   /** The configuration the session was started with: editing the agent restarts it (not the model) */
   agentKey: string;
   /** Model asked for (agent.model): a different one is switched in the live session */
   model: string | undefined;
   ctx: McpSessionContext;
   session: Promise<SessionLike>;
   running: boolean;
}

const agentKeyOf = (agent: AiAgentConfig) => JSON.stringify({ ...agent, model: undefined });

const defaultCwd = (workspaceUid: string) => {
   const dir = path.join(agentTmpRoot(), workspaceUid.replace(/[^\w-]/g, '_'));
   fs.mkdirSync(dir, { recursive: true });
   return dir;
};

/** One ACP session per workspace, started lazily on its first prompt */
export class AgentSessionManager {
   private readonly sessions = new Map<string, Entry>();
   private readonly deps: AgentSessionManagerDeps;

   constructor (deps: AgentSessionManagerDeps) {
      this.deps = deps;
   }

   async prompt (p: AiPromptParams): Promise<{ stopReason: string }> {
      try {
         if (!this.deps.isEnabled())
            throw new AiError('ai-disabled', 'AI agents are disabled in the settings');

         const policy = resolveAiPolicy(p.connection.ai);
         if (!isAiEnabled(policy))
            throw new AiError('ai-disabled', 'AI is disabled for this connection');

         const client = this.deps.connections[p.workspaceUid];
         if (!client) throw new Error('Workspace not connected');

         let entry = this.sessions.get(p.workspaceUid);
         if (entry?.running) throw new Error('A prompt is already running');

         if (entry && entry.agentKey !== agentKeyOf(p.agent)) {
            await this.stop(p.workspaceUid);
            entry = undefined;
         }

         if (entry) {
            // The MCP server reads the context at every request: schema and policy changes apply at once
            entry.ctx.policy = policy;
            entry.ctx.defaultSchema = p.schema;
         }
         else
            entry = this.startEntry(p, client, policy);

         entry.running = true;
         try {
            const session = await entry.session;
            if (p.agent.model && p.agent.model !== entry.model) {
               await session.setModel?.(p.agent.model);
               entry.model = p.agent.model;
            }
            return await session.prompt(p.prompt);
         }
         finally {
            entry.running = false;
         }
      }
      catch (err) {
         this.emitError(p.workspaceUid, err);
         throw err;
      }
   }

   private startEntry (p: AiPromptParams, client: DatabaseClient, policy: McpSessionContext['policy']): Entry {
      const { workspaceUid } = p;
      const planner = hasCapability(client, 'explain') ? client : null;
      const ctx: McpSessionContext = {
         connectionName: p.connection.name || p.connection.uid,
         reader: clientStructureReader(client),
         policy,
         defaultSchema: p.schema,
         workspaceUid,
         tabs: this.deps.tabs,
         help: this.deps.help,
         // Estimated only, on the pool: never on a tab of the user (no tabUid), never run
         ...(planner ? { explain: (sql: string, schema: string | null) => planner.explainQuery({ query: sql, schema: schema ?? undefined, autocommit: true, forAgent: true }) } : {})
      };
      const start = this.deps.startSession ?? startAgentSession;
      const entry: Entry = { agentId: p.agent.id, agentKey: agentKeyOf(p.agent), model: p.agent.model, ctx, running: false, session: null };

      entry.session = start({
         agent: p.agent,
         mcp: ctx,
         cwd: (this.deps.cwdFor ?? defaultCwd)(workspaceUid),
         onUpdate: update => this.deps.emit({ workspaceUid, kind: 'update', update }),
         onModels: models => this.deps.emit({ workspaceUid, kind: 'models', agentId: p.agent.id, models })
      }).then(session => {
         session.onEnded(err => {
            if (this.sessions.get(workspaceUid) === entry) this.sessions.delete(workspaceUid);
            this.deps.emit({ workspaceUid, kind: 'ended', error: err ? { code: err.code, message: err.message } : undefined });
         });
         return session;
      });
      // A failed start leaves no session behind: the next prompt tries again
      entry.session.catch(() => {
         if (this.sessions.get(workspaceUid) === entry) this.sessions.delete(workspaceUid);
      });

      this.sessions.set(workspaceUid, entry);
      return entry;
   }

   private emitError (workspaceUid: string, err: unknown) {
      const code = err instanceof AiError ? err.code : 'agent-protocol';
      this.deps.emit({ workspaceUid, kind: 'error', error: { code, message: (err as Error)?.message ?? String(err) } });
   }

   async cancel (workspaceUid: string) {
      const entry = this.sessions.get(workspaceUid);
      if (!entry) return;
      const session = await entry.session.catch((): null => null);
      await session?.cancel();
   }

   async stop (workspaceUid: string) {
      const entry = this.sessions.get(workspaceUid);
      if (!entry) return;
      this.sessions.delete(workspaceUid);
      this.deps.tabs?.cancelAll(workspaceUid);
      const session = await entry.session.catch((): null => null);
      await session?.stop();
   }

   get hasSessions () {
      return this.sessions.size > 0;
   }

   async stopAll () {
      await Promise.all([...this.sessions.keys()].map(uid => this.stop(uid)));
   }
}
