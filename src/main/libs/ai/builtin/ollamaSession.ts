/* eslint-disable camelcase */ // tool_calls, tool_name: field names of the Ollama API
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AiModelState, AiPromptBlock } from 'common/interfaces/ai';
import { DEFAULT_OLLAMA_ENDPOINT } from 'common/libs/aiAgentPresets';

import type { AcpSessionOptions, AgentInfo } from '../acp/acpSession';
import { toAcpPrompt } from '../acp/promptBlocks';
import { AiError } from '../AiError';
import { createAntaresMcpServer } from '../mcp/antaresMcpServer';
import { ANTARES_MCP_INSTRUCTIONS } from '../mcp/instructions';

/*
 * Built-in agent: Antares runs the agent loop itself against an Ollama server (/api/chat with tools).
 * The model only sees the Antares tools, called in process: no shell, files or web, by construction.
 * It emits the same `session/update` shapes as an ACP agent, so the renderer treats both alike.
 */

/** Tool rounds of one prompt before giving up (a small model can loop) */
export const MAX_TOOL_ROUNDS = 12;
const CONNECT_TIMEOUT = 5000;

interface OllamaMessage {
   role: 'system' | 'user' | 'assistant' | 'tool';
   content: string;
   thinking?: string;
   tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
   tool_name?: string;
}

interface OllamaTool { type: 'function'; function: { name: string; description: string; parameters: unknown } }

const endpointOf = (endpoint?: string) => (endpoint || DEFAULT_OLLAMA_ENDPOINT).replace(/\/+$/, '');

async function getJson<T> (url: string, init?: RequestInit, timeoutMs = CONNECT_TIMEOUT): Promise<T> {
   const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
   if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
   return await response.json() as T;
}

/** Models installed on an Ollama server that can call tools (the others can't use Antares) */
export async function listOllamaModels (endpoint?: string): Promise<string[]> {
   const base = endpointOf(endpoint);
   const { models } = await getJson<{ models: { name: string }[] }>(`${base}/api/tags`);
   const names = await Promise.all((models ?? []).map(async ({ name }) => {
      const { capabilities = [] } = await getJson<{ capabilities?: string[] }>(`${base}/api/show`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ model: name })
      }).catch((): { capabilities?: string[] } => ({}));
      return capabilities.includes('tools') ? name : null;
   }));
   return names.filter(Boolean).sort((a, b) => a.localeCompare(b));
}

type ToolCall = NonNullable<OllamaMessage['tool_calls']>[number];

/** A reply that may be a tool call written as text: held back from the chat until the stream ends */
const MAYBE_TEXT_TOOL_CALL = /^\s*(?:[{[]|```|<tool_call>)/;

/**
 * Tool calls written in the reply text instead of `tool_calls` (models whose template Ollama can't parse, e.g.
 * qwen2.5-coder): `{"name": ..., "arguments": {...}}`, an array of them, one per line, in a code fence or in
 * <tool_call> tags. Null unless the whole text is calls to known tools.
 */
export function parseTextToolCalls (text: string, toolNames: string[]): ToolCall[] | null {
   const body = text
      .replace(/<\/?tool_call>/g, '\n')
      .replace(/```(?:json)?/g, '\n')
      .trim();
   if (!body) return null;

   const parse = (json: string): unknown => {
      try {
         return JSON.parse(json);
      }
      catch {
         return undefined;
      }
   };
   let values = parse(body);
   if (values === undefined) {
      const lines = body.split('\n').map(l => l.trim()).filter(Boolean).map(parse);
      if (lines.some(v => v === undefined)) return null;
      values = lines;
   }

   const calls: ToolCall[] = [];
   for (const value of Array.isArray(values) ? values : [values]) {
      const call = value as { name?: unknown; arguments?: unknown; parameters?: unknown; function?: { name?: unknown; arguments?: unknown } };
      const name = call?.function?.name ?? call?.name;
      let args = call?.function?.arguments ?? call?.arguments ?? call?.parameters ?? {};
      if (typeof args === 'string') args = parse(args);
      if (typeof name !== 'string' || !toolNames.includes(name) || !args || typeof args !== 'object' || Array.isArray(args)) return null;
      calls.push({ function: { name, arguments: args as Record<string, unknown> } });
   }
   return calls.length ? calls : null;
}

/** Capabilities of a model; refuses models that are missing or can't call tools */
async function toolCapabilities (endpoint: string, model: string): Promise<string[]> {
   let capabilities: string[] = [];
   try {
      ({ capabilities = [] } = await getJson<{ capabilities?: string[] }>(`${endpoint}/api/show`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ model })
      }));
   }
   catch (err) {
      throw new AiError('agent-not-found', `Model ${model} is not available on ${endpoint}: pull it with "ollama pull ${model}". ${(err as Error).message}`);
   }
   if (!capabilities.includes('tools'))
      throw new AiError('model-no-tools', `Model ${model} cannot call tools: choose a model with tool support (e.g. qwen3, llama3.1).`);
   return capabilities;
}

/** A prompt as plain text: Ollama messages have no embedded documents */
const promptText = (prompt: string | AiPromptBlock[]) => typeof prompt === 'string'
   ? prompt
   : toAcpPrompt(prompt, { embeddedContext: false }).map(b => b.type === 'text' ? b.text : '').filter(Boolean).join('\n\n');

export class OllamaSession {
   agentInfo: AgentInfo;
   private readonly opts: AcpSessionOptions;
   private readonly endpoint: string;
   private model: string;
   private readonly client: Client;
   private readonly tools: OllamaTool[];
   private readonly messages: OllamaMessage[];
   private thinking: boolean;
   private modelOptions: string[] = [];
   private controller: AbortController | null = null;
   private callSeq = 0;

   private constructor (init: { opts: AcpSessionOptions; endpoint: string; model: string; client: Client; tools: OllamaTool[]; version: string; thinking: boolean }) {
      this.opts = init.opts;
      this.endpoint = init.endpoint;
      this.model = init.model;
      this.client = init.client;
      this.tools = init.tools;
      this.thinking = init.thinking;
      this.messages = [{ role: 'system', content: ANTARES_MCP_INSTRUCTIONS }];
      this.agentInfo = { name: 'Ollama', version: init.version, mcpHttp: true, embeddedContext: false };
   }

   static async start (opts: AcpSessionOptions): Promise<OllamaSession> {
      const endpoint = endpointOf(opts.agent.endpoint);
      const model = opts.agent.model;

      let version: string;
      try {
         ({ version } = await getJson<{ version: string }>(`${endpoint}/api/version`));
      }
      catch (err) {
         throw new AiError('agent-not-found', `Ollama is not reachable at ${endpoint}: start it (ollama serve) or check the address. ${(err as Error).message}`);
      }
      if (!model) throw new AiError('agent-not-found', 'No model chosen for the Ollama agent: pick one in the settings.');

      const capabilities = await toolCapabilities(endpoint, model);

      // The Antares MCP server, in process
      const server = createAntaresMcpServer(opts.mcp);
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: 'antares-builtin', version: '1.0.0' });
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const tools: OllamaTool[] = (await client.listTools()).tools.map(tool => ({
         type: 'function',
         function: { name: tool.name, description: tool.description ?? '', parameters: tool.inputSchema }
      }));

      const session = new OllamaSession({ opts, endpoint, model, client, tools, version, thinking: capabilities.includes('thinking') });
      session.modelOptions = await listOllamaModels(endpoint).catch((): string[] => [model]);
      session.emitModels();
      return session;
   }

   /** Installed models that can call tools */
   get models (): AiModelState {
      return { options: this.modelOptions.map(id => ({ id, name: id })), current: this.model };
   }

   private emitModels () {
      this.opts.onModels?.(this.models);
   }

   /** Model of the next requests; the conversation goes on with it */
   async setModel (model: string) {
      if (model === this.model) return;
      const capabilities = await toolCapabilities(this.endpoint, model);
      this.model = model;
      this.thinking = capabilities.includes('thinking');
      if (!this.modelOptions.includes(model)) this.modelOptions = [...this.modelOptions, model].sort((a, b) => a.localeCompare(b));
      this.emitModels();
   }

   async prompt (prompt: string | AiPromptBlock[]): Promise<{ stopReason: string }> {
      this.messages.push({ role: 'user', content: promptText(prompt) });
      this.controller = new AbortController();
      const { signal } = this.controller;

      try {
         for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
            const reply = await this.chat(signal);
            this.messages.push(reply);
            if (!reply.tool_calls?.length) return { stopReason: 'end_turn' };

            for (const call of reply.tool_calls) {
               const result = await this.runTool(call.function.name, call.function.arguments ?? {});
               this.messages.push({ role: 'tool', tool_name: call.function.name, content: result });
            }
         }
         return { stopReason: 'max_turn_requests' };
      }
      catch (err) {
         if (signal.aborted) return { stopReason: 'cancelled' };
         if (err instanceof AiError) throw err;
         throw new AiError('agent-protocol', `Ollama: ${(err as Error).message}`);
      }
      finally {
         this.controller = null;
      }
   }

   /** One streamed /api/chat call: text and reasoning go to the chat as they arrive */
   private async chat (signal: AbortSignal): Promise<OllamaMessage> {
      const response = await fetch(`${this.endpoint}/api/chat`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ model: this.model, messages: this.messages, tools: this.tools, stream: true, ...(this.thinking ? { think: true } : {}) }),
         signal
      });
      if (!response.ok || !response.body) throw new Error(`${response.status} ${await response.text().catch((): string => '')}`);

      const reply: OllamaMessage = { role: 'assistant', content: '' };
      const sendText = (text: string) => this.opts.onUpdate({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } as never);
      // Text that may be a tool call is held back; 'streaming' once it is clearly an answer
      let textMode = 'undecided' as 'undecided' | 'held' | 'streaming';
      let sent = 0;
      const decoder = new TextDecoder();
      const reader = response.body.getReader();
      let buffer = '';

      const handle = (line: string) => {
         if (!line.trim()) return;
         const chunk = JSON.parse(line) as { message?: OllamaMessage; error?: string };
         if (chunk.error) throw new Error(chunk.error);
         const message = chunk.message;
         if (!message) return;
         if (message.thinking) {
            reply.thinking = (reply.thinking ?? '') + message.thinking;
            this.opts.onUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: message.thinking } } as never);
         }
         if (message.content) {
            reply.content += message.content;
            if (textMode === 'undecided' && reply.content.trim())
               textMode = MAYBE_TEXT_TOOL_CALL.test(reply.content) ? 'held' : 'streaming';
            if (textMode === 'streaming') {
               sendText(reply.content.slice(sent));
               sent = reply.content.length;
            }
         }
         if (message.tool_calls?.length) reply.tool_calls = [...(reply.tool_calls ?? []), ...message.tool_calls];
      };

      for (;;) {
         const { value, done } = await reader.read();
         if (done) break;
         buffer += decoder.decode(value, { stream: true });
         const lines = buffer.split('\n');
         buffer = lines.pop() ?? '';
         lines.forEach(handle);
      }
      handle(buffer);

      // Held text: tool calls written as text run as tool calls, anything else goes to the chat now
      if (textMode === 'held') {
         const calls = reply.tool_calls?.length ? null : parseTextToolCalls(reply.content, this.tools.map(t => t.function.name));
         if (calls) {
            reply.tool_calls = calls;
            reply.content = '';
         }
         else sendText(reply.content);
      }
      return reply;
   }

   /** Runs an Antares tool and reports it like an ACP tool call */
   private async runTool (name: string, args: Record<string, unknown>): Promise<string> {
      const toolCallId = `ollama-${++this.callSeq}`;
      this.opts.onUpdate({ sessionUpdate: 'tool_call', toolCallId, title: `antares: ${name}`, kind: 'read', status: 'in_progress' } as never);
      let text: string;
      try {
         const result = await this.client.callTool({ name, arguments: args }) as { content: { type: string; text?: string }[] };
         text = result.content.map(c => c.text ?? '').join('\n');
      }
      catch (err) {
         text = `Tool error: ${(err as Error).message}`;
      }
      this.opts.onUpdate({
         sessionUpdate: 'tool_call_update',
         toolCallId,
         status: 'completed',
         content: [{ type: 'content', content: { type: 'text', text } }]
      } as never);
      return text;
   }

   async cancel () {
      this.controller?.abort();
   }

   async stop () {
      this.controller?.abort();
      await this.client.close().catch((): void => undefined);
   }

   /** No process to crash: the built-in agent never ends by itself */
   onEnded (): void {
      // nothing to report
   }
}
