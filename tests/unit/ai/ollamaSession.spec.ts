/* eslint-disable camelcase */ // tool_name: field name of the Ollama API
/**
 * Built-in agent against a fake Ollama server (/api/version, /api/show, /api/chat streamed as NDJSON).
 */
import * as http from 'http';
import { AddressInfo } from 'net';
import { afterEach, describe, expect, it } from 'vitest';

import { AiAgentConfig, AiModelState } from '../../../src/common/interfaces/ai';
import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { AiError } from '../../../src/main/libs/ai/AiError';
import { listOllamaModels, OllamaSession, parseTextToolCalls } from '../../../src/main/libs/ai/builtin/ollamaSession';
import { fakeReader } from './fakeReader';

type ChatTurn = { chunks: Record<string, unknown>[]; delayMs?: number };

interface FakeOllama { url: string; requests: Record<string, unknown>[]; close: () => Promise<void> }

/** Capabilities of every model, or by model name (the names are also the installed models) */
type Capabilities = string[] | Record<string, string[]>;

async function fakeOllama (turns: ChatTurn[], capabilities: Capabilities = ['completion', 'tools']): Promise<FakeOllama> {
   const requests: Record<string, unknown>[] = [];
   let turn = 0;
   const sockets = new Set<import('net').Socket>();
   const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', c => {
         body += c;
      });
      req.on('end', async () => {
         if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.40.18' }));
         if (req.url === '/api/show') {
            const model = JSON.parse(body).model as string;
            if (Array.isArray(capabilities)) return res.end(JSON.stringify({ capabilities }));
            if (!capabilities[model]) {
               res.statusCode = 404;
               return res.end(JSON.stringify({ error: 'model not found' }));
            }
            return res.end(JSON.stringify({ capabilities: capabilities[model] }));
         }
         if (req.url === '/api/tags') {
            const names = Array.isArray(capabilities) ? ['qwen3:8b'] : Object.keys(capabilities);
            return res.end(JSON.stringify({ models: names.map(name => ({ name })) }));
         }
         if (req.url === '/api/chat') {
            requests.push(JSON.parse(body));
            const current = turns[Math.min(turn++, turns.length - 1)];
            res.writeHead(200, { 'content-type': 'application/x-ndjson' });
            for (const chunk of current.chunks) {
               if (current.delayMs) await new Promise(resolve => setTimeout(resolve, current.delayMs));
               if (res.destroyed) return;
               res.write(JSON.stringify(chunk) + '\n');
            }
            return res.end();
         }
         res.statusCode = 404;
         res.end();
      });
   });
   server.on('connection', s => {
      sockets.add(s);
      s.on('close', () => sockets.delete(s));
   });
   await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
   return {
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      requests,
      close: () => new Promise(resolve => {
         sockets.forEach(s => s.destroy());
         server.close(() => resolve());
      })
   };
}

const agent = (endpoint: string, model = 'qwen3:8b'): AiAgentConfig =>
   ({ id: 'o', name: 'Ollama', command: '', args: [], env: {}, kind: 'ollama', endpoint, model });

const reader = fakeReader([{ schema: 'shop', name: 'orders', type: 'table', comment: '', columns: [], indexes: [], foreignKeys: [], ddl: null }]);

let ollama: FakeOllama | null = null;
let session: OllamaSession | null = null;

afterEach(async () => {
   await session?.stop();
   await ollama?.close();
   session = null;
   ollama = null;
});

async function start (turns: ChatTurn[], capabilities?: Capabilities) {
   ollama = await fakeOllama(turns, capabilities);
   const updates: Record<string, unknown>[] = [];
   const models: AiModelState[] = [];
   session = await OllamaSession.start({
      agent: agent(ollama.url),
      mcp: { connectionName: 'Shop', reader, policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: 'shop' },
      cwd: '',
      onUpdate: u => updates.push(u as Record<string, unknown>),
      onModels: m => models.push(m)
   });
   return { session, updates, models };
}

const say = (text: string, done = false) => ({ message: { role: 'assistant', content: text }, done });

describe('built-in Ollama agent', { timeout: 20000 }, () => {
   it('streams the answer as message chunks', async () => {
      const { session, updates } = await start([{ chunks: [say('Hel'), say('lo'), say('', true)] }]);
      expect(await session.prompt('hi')).toEqual({ stopReason: 'end_turn' });
      expect(updates.filter(u => u.sessionUpdate === 'agent_message_chunk').map(u => (u.content as { text: string }).text)).toEqual(['Hel', 'lo']);
      expect(session.agentInfo).toMatchObject({ name: 'Ollama', version: '0.40.18', mcpHttp: true });
   });

   it('sends the instructions, the model and the Antares tools', async () => {
      const { session } = await start([{ chunks: [say('ok', true)] }]);
      await session.prompt('hi');
      const request = ollama.requests[0] as { model: string; messages: { role: string; content: string }[]; tools: { function: { name: string } }[] };
      expect(request.model).toBe('qwen3:8b');
      expect(request.messages[0].role).toBe('system');
      expect(request.messages[0].content).toContain('list_schemas');
      expect(request.messages.at(-1)).toEqual({ role: 'user', content: 'hi' });
      expect(request.tools.map(t => t.function.name)).toContain('describe_table');
   });

   it('runs a tool call and continues with its result', async () => {
      const { session, updates } = await start([
         { chunks: [{ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'list_schemas', arguments: {} } }] }, done: true }] },
         { chunks: [say('There is one schema.', true)] }
      ]);
      expect(await session.prompt('schemas?')).toEqual({ stopReason: 'end_turn' });
      const done = updates.find(u => u.sessionUpdate === 'tool_call_update') as { status: string; content: { content: { text: string } }[] };
      expect(done.status).toBe('completed');
      expect(done.content[0].content.text).toContain('"shop"');
      const second = ollama.requests[1] as { messages: { role: string; content: string; tool_name?: string }[] };
      expect(second.messages.at(-1)).toMatchObject({ role: 'tool', tool_name: 'list_schemas' });
      expect(second.messages.at(-1).content).toContain('"shop"');
   });

   it('keeps the conversation between prompts', async () => {
      const { session } = await start([{ chunks: [say('first', true)] }, { chunks: [say('second', true)] }]);
      await session.prompt('one');
      await session.prompt('two');
      const second = ollama.requests[1] as { messages: { role: string; content: string }[] };
      expect(second.messages.map(m => m.content)).toEqual(expect.arrayContaining(['one', 'first', 'two']));
   });

   it('reasoning goes to thought chunks', async () => {
      const { session, updates } = await start([{ chunks: [{ message: { role: 'assistant', content: '', thinking: 'let me see' }, done: false }, say('ok', true)] }]);
      await session.prompt('hi');
      expect(updates.find(u => u.sessionUpdate === 'agent_thought_chunk')).toMatchObject({ content: { text: 'let me see' } });
   });

   it('cancel stops the turn', async () => {
      const { session } = await start([{ chunks: [say('a'), say('b'), say('c'), say('d', true)], delayMs: 300 }]);
      const turn = session.prompt('long');
      await new Promise(resolve => setTimeout(resolve, 200));
      await session.cancel();
      expect(await turn).toEqual({ stopReason: 'cancelled' });
   });

   it('a server that does not answer is reported as not found', async () => {
      await expect(OllamaSession.start({
         agent: agent('http://127.0.0.1:9'),
         mcp: { connectionName: 'Shop', reader, policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: null },
         cwd: '',
         onUpdate: () => undefined
      })).rejects.toMatchObject({ code: 'agent-not-found' });
   });

   it('a model without tool support is refused', async () => {
      const error = await start([{ chunks: [say('x', true)] }], ['completion']).catch((err: AiError) => err);
      expect(error).toMatchObject({ code: 'model-no-tools' });
   });

   it('a tool call written as text (qwen2.5-coder) runs as a tool call and is not shown', async () => {
      const { session, updates } = await start([
         { chunks: [say('{"name": "list_'), say('schemas", "arguments": {}}', true)] },
         { chunks: [say('There is one schema.', true)] }
      ]);
      expect(await session.prompt('schemas?')).toEqual({ stopReason: 'end_turn' });
      expect(updates.find(u => u.sessionUpdate === 'tool_call_update')).toMatchObject({ status: 'completed' });
      expect(updates.filter(u => u.sessionUpdate === 'agent_message_chunk').map(u => (u.content as { text: string }).text)).toEqual(['There is one schema.']);
   });

   it('held text that is not a tool call reaches the chat at the end', async () => {
      const { session, updates } = await start([{ chunks: [say('```sql\nSELECT 1'), say('\n```', true)] }]);
      await session.prompt('hi');
      expect(updates.filter(u => u.sessionUpdate === 'agent_message_chunk').map(u => (u.content as { text: string }).text)).toEqual(['```sql\nSELECT 1\n```']);
      expect(updates.some(u => u.sessionUpdate === 'tool_call')).toBe(false);
   });
});

describe('model of the built-in agent', { timeout: 20000 }, () => {
   const installed = { 'llama3.1:8b': ['completion', 'tools'], 'qwen3:8b': ['completion', 'tools', 'thinking'], 'gemma:2b': ['completion'] };

   it('reports the installed models that can call tools and the one in use', async () => {
      const { models } = await start([{ chunks: [say('ok', true)] }], installed);
      expect(models.at(-1)).toEqual({
         options: [{ id: 'llama3.1:8b', name: 'llama3.1:8b' }, { id: 'qwen3:8b', name: 'qwen3:8b' }],
         current: 'qwen3:8b'
      });
      expect(await listOllamaModels(ollama.url)).toEqual(['llama3.1:8b', 'qwen3:8b']);
   });

   it('switches model keeping the conversation', async () => {
      const { session, models } = await start([{ chunks: [say('first', true)] }, { chunks: [say('second', true)] }], installed);
      await session.prompt('one');
      await session.setModel('llama3.1:8b');
      await session.prompt('two');
      const second = ollama.requests[1] as { model: string; think?: boolean; messages: { content: string }[] };
      expect(second.model).toBe('llama3.1:8b');
      expect(second.think).toBeUndefined();
      expect(second.messages.map(m => m.content)).toEqual(expect.arrayContaining(['one', 'first', 'two']));
      expect(models.at(-1).current).toBe('llama3.1:8b');
   });

   it('refuses a model that cannot call tools and keeps the current one', async () => {
      const { session } = await start([{ chunks: [say('ok', true)] }], installed);
      await expect(session.setModel('gemma:2b')).rejects.toMatchObject({ code: 'model-no-tools' });
      expect(session.models.current).toBe('qwen3:8b');
   });
});

describe('tool calls written as text', () => {
   const tools = ['list_tables', 'describe_table'];

   it('reads the usual shapes', () => {
      const call = { function: { name: 'list_tables', arguments: { schema: 'main' } } };
      expect(parseTextToolCalls('{"name": "list_tables", "arguments": {"schema": "main"}}', tools)).toEqual([call]);
      expect(parseTextToolCalls('```json\n{"name": "list_tables", "parameters": {"schema": "main"}}\n```', tools)).toEqual([call]);
      expect(parseTextToolCalls('<tool_call>\n{"name": "list_tables", "arguments": "{\\"schema\\": \\"main\\"}"}\n</tool_call>', tools)).toEqual([call]);
      expect(parseTextToolCalls('{"name": "list_tables", "arguments": {}}\n{"name": "describe_table", "arguments": {"table": "t"}}', tools)).toHaveLength(2);
   });

   it('anything else is not a tool call', () => {
      expect(parseTextToolCalls('{"name": "drop_database", "arguments": {}}', tools)).toBeNull();
      expect(parseTextToolCalls('{"rows": 3}', tools)).toBeNull();
      expect(parseTextToolCalls('```sql\nSELECT 1\n```', tools)).toBeNull();
      expect(parseTextToolCalls('{"name": "list_tables", "arguments": {}} and more text', tools)).toBeNull();
   });
});
