/**
 * Scripted ACP agent for tests. Run with Electron as Node:
 *   ELECTRON_RUN_AS_NODE=1 FAKE_AGENT_SCRIPT='[...]' electron tests/helpers/fakeAgent.mjs
 *
 * Each prompt runs the steps of FAKE_AGENT_SCRIPT (JSON array, see fakeAgentScripts.ts).
 * FAKE_AGENT_NO_HTTP=1: no HTTP MCP capability. FAKE_AGENT_AUTH=1: session/new requires authentication.
 * FAKE_AGENT_HANG_INIT=1: never answers initialize. FAKE_AGENT_MODELS=1: offers the models "fast" and "smart" (grouped)
 * as a session config option. FAKE_AGENT_CRASH_ON_MODEL=1: dies when asked to switch the model, without answering.
 */
import { Readable, Writable } from 'node:stream';

import { agent, ndJsonStream, RequestError } from '@agentclientprotocol/sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const script = JSON.parse(process.env.FAKE_AGENT_SCRIPT || '[]');
let mcpServer = null;
let newSessionMeta = null;
let cancelled = null;
let model = 'fast';

const modelOptions = () => [{
   id: 'model',
   name: 'Model',
   category: 'model',
   type: 'select',
   currentValue: model,
   options: [{ group: 'all', name: 'All', options: [{ value: 'fast', name: 'Fast' }, { value: 'smart', name: 'Smart', description: 'Slower' }] }]
}];

const say = (cx, sessionId, text) => cx.notify('session/update', {
   sessionId,
   update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
});

async function callMcp (name, args) {
   const headers = Object.fromEntries(mcpServer.headers.map(h => [h.name, h.value]));
   const client = new Client({ name: 'fake-agent', version: '1.0.0' });
   await client.connect(new StreamableHTTPClientTransport(new URL(mcpServer.url), { requestInit: { headers } }));
   try {
      const result = await client.callTool({ name, arguments: args });
      return result.content.map(c => c.text).join('\n');
   }
   finally {
      await client.close();
   }
}

const app = agent({ name: 'fake-agent' })
   .onRequest('initialize', async () => {
      if (process.env.FAKE_AGENT_HANG_INIT === '1') await new Promise(() => {});
      return {
         protocolVersion: 1,
         agentCapabilities: { mcpCapabilities: { http: process.env.FAKE_AGENT_NO_HTTP !== '1' } },
         authMethods: []
      };
   })
   .onRequest('session/new', async ({ params }) => {
      if (process.env.FAKE_AGENT_AUTH === '1') throw RequestError.authRequired();
      mcpServer = params.mcpServers.find(s => s.name === 'antares');
      newSessionMeta = params._meta ?? null;
      return { sessionId: 'fake-session', ...(process.env.FAKE_AGENT_MODELS === '1' ? { configOptions: modelOptions() } : {}) };
   })
   .onRequest('session/set_config_option', async ({ params }) => {
      if (process.env.FAKE_AGENT_CRASH_ON_MODEL === '1') process.exit(3);
      if (params.configId === 'model') model = params.value;
      return { configOptions: modelOptions() };
   })
   .onNotification('session/cancel', () => {
      cancelled?.();
   })
   .onRequest('session/prompt', async ({ params, client: cx }) => {
      const { sessionId } = params;
      let n = 0;
      // Results of earlier steps (`save`), referenced in later arguments as {{name.path}}
      const vars = {};
      const resolve = value => typeof value === 'string'
         ? value.replace(/\{\{([\w.]+)\}\}/g, (_, path) => path.split('.').reduce((o, k) => o?.[k], vars) ?? '')
         : Array.isArray(value)
            ? value.map(resolve)
            : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v)])) : value;

      for (const step of script) {
         if (step.wait)
            await new Promise(r => setTimeout(r, step.wait));
         else if (step.say !== undefined)
            await say(cx, sessionId, step.say);
         else if (step.mcp) {
            const toolCallId = `call-${++n}`;
            await cx.notify('session/update', {
               sessionId,
               update: { sessionUpdate: 'tool_call', toolCallId, title: `mcp__antares__${step.mcp}`, kind: 'read', status: 'in_progress' }
            });
            let text;
            try {
               text = await callMcp(step.mcp, resolve(step.args ?? {}));
               if (step.save) {
                  try {
                     vars[step.save] = JSON.parse(text);
                  }
                  catch (_) {
                     vars[step.save] = text;
                  }
               }
            }
            catch (err) {
               // Surfaced to the test instead of a bare "Internal error" (diagnoses flaky runs)
               throw RequestError.internalError({ tool: step.mcp }, `MCP call failed: ${err?.stack ?? err}`);
            }
            await cx.notify('session/update', {
               sessionId,
               update: { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', content: [{ type: 'content', content: { type: 'text', text } }] }
            });
         }
         else if (step.askPermission) {
            const response = await cx.request('session/request_permission', {
               sessionId,
               toolCall: { toolCallId: `perm-${++n}`, ...step.askPermission },
               options: [
                  { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
                  { optionId: 'reject', name: 'Reject', kind: 'reject_once' }
               ]
            });
            const outcome = response.outcome.outcome === 'selected' ? response.outcome.optionId : 'cancelled';
            await say(cx, sessionId, `permission:${outcome}`);
         }
         else if (step.waitCancel) {
            await new Promise(resolve => {
               cancelled = resolve;
            });
            return { stopReason: 'cancelled' };
         }
         else if (step.commands) {
            await cx.notify('session/update', {
               sessionId,
               update: { sessionUpdate: 'available_commands_update', availableCommands: step.commands }
            });
         }
         else if (step.crash !== undefined) {
            process.stderr.write('fake agent crashing\n');
            process.exit(step.crash);
         }
         else if (step.sayModel)
            await say(cx, sessionId, `model:${model}`);
         else if (step.echoNewSessionMeta)
            await say(cx, sessionId, JSON.stringify(newSessionMeta));
         else if (step.stdoutGarbage)
            process.stdout.write(`${step.stdoutGarbage}\n`);
      }

      return { stopReason: 'end_turn' };
   });

app.connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
