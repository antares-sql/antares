import { AiModelState } from 'common/interfaces/ai';

import type { AcpSession, AcpSessionOptions, AgentInfo } from './acp/acpSession';
import type { AiError } from './AiError';

/** What AgentSessionManager and testAgent need from a session, ACP or built-in */
export interface AgentSession {
   agentInfo: AgentInfo | null;
   prompt: AcpSession['prompt'];
   cancel (): Promise<void>;
   stop (): Promise<void>;
   onEnded (cb: (err?: AiError) => void): void;
   /** Models the agent offers (null if it declares none) */
   readonly models: AiModelState | null;
   /** Switches model keeping the conversation */
   setModel (model: string): Promise<void>;
}

/**
 * Starts the session of an agent: an external ACP agent, or the built-in agent talking to Ollama.
 * The agent SDKs are loaded here, at the first session, not when the app starts
 */
export const startAgentSession = async (opts: AcpSessionOptions): Promise<AgentSession> => {
   if (opts.agent.kind === 'ollama') {
      const { OllamaSession } = await import('./builtin/ollamaSession');
      return OllamaSession.start(opts);
   }
   const { AcpSession } = await import('./acp/acpSession');
   return AcpSession.start(opts);
};
