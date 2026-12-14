import { AiModelState } from 'common/interfaces/ai';

import { AcpSession, AcpSessionOptions, AgentInfo } from './acp/acpSession';
import { AiError } from './AiError';
import { OllamaSession } from './builtin/ollamaSession';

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

/** Starts the session of an agent: an external ACP agent, or the built-in agent talking to Ollama */
export const startAgentSession = (opts: AcpSessionOptions): Promise<AgentSession> =>
   opts.agent.kind === 'ollama' ? OllamaSession.start(opts) : AcpSession.start(opts);
