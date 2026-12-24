import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';

import { AiConnectionPolicy, AiTabAction } from '../../../src/common/interfaces/ai';
import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { ANTARES_TOOL_NAMES, parseAntaresToolName } from '../../../src/common/libs/aiToolNames';
import { createAntaresMcpServer } from '../../../src/main/libs/ai/mcp/antaresMcpServer';
import { ANTARES_MCP_INSTRUCTIONS } from '../../../src/main/libs/ai/mcp/instructions';
import { TabBridge } from '../../../src/main/libs/ai/tabBridge';
import { fakeReader } from './fakeReader';

async function connect (bridgeImpl: (uid: string, a: AiTabAction) => Promise<unknown>, policy: Partial<AiConnectionPolicy> = { preset: 'custom', dataAccess: 'structureOnly' }) {
   const tabs: TabBridge = { request: vi.fn(bridgeImpl), respond: vi.fn(), cancelAll: vi.fn() };
   const server = createAntaresMcpServer({
      connectionName: 'Shop',
      reader: fakeReader([]),
      policy: resolveAiPolicy(policy),
      defaultSchema: null,
      workspaceUid: 'w1',
      tabs,
      explain: vi.fn()
   });
   const [ct, st] = InMemoryTransport.createLinkedPair();
   const client = new Client({ name: 't', version: '1' });
   await Promise.all([server.connect(st), client.connect(ct)]);
   return { client, tabs };
}

const call = async (client: Client, name: string, args: Record<string, unknown>) => {
   const r = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] };
   return { isError: r.isError, text: r.content[0].text };
};

describe('Antares MCP tab tools', () => {
   it('registers every tool name the matcher knows', async () => {
      const { client } = await connect(async () => null);
      const { tools } = await client.listTools();
      expect(tools.map(t => t.name).sort()).toEqual([...ANTARES_TOOL_NAMES].sort());
   });

   it('open_query_tab forwards sql and title', async () => {
      const { client, tabs } = await connect(async () => ({ tabId: 't1' }));
      const r = await call(client, 'open_query_tab', { sql: 'SELECT 1', title: 'Users' });
      expect(tabs.request).toHaveBeenCalledWith('w1', { action: 'open', sql: 'SELECT 1', title: 'Users' }, undefined);
      expect(JSON.parse(r.text)).toEqual({ tabId: 't1' });
   });

   it('propose_change forwards reason and preview', async () => {
      const { client, tabs } = await connect(async () => ({ tabId: 't2', state: 'pending' }));
      await call(client, 'propose_change', { sql: 'UPDATE t SET a = 1 WHERE id = 1', reason: 'fix', preview_sql: 'SELECT * FROM t WHERE id = 1' });
      expect(tabs.request).toHaveBeenCalledWith('w1', { action: 'propose', sql: 'UPDATE t SET a = 1 WHERE id = 1', reason: 'fix', previewSql: 'SELECT * FROM t WHERE id = 1' }, undefined);
   });

   it('tab tools map to their actions', async () => {
      const { client, tabs } = await connect(async () => ({}));
      await call(client, 'list_tabs', {});
      await call(client, 'read_tab', { tab_id: 't1' });
      await call(client, 'write_to_tab', { tab_id: 't1', sql: 'SELECT 2', version: 'v1' });
      await call(client, 'request_tab_access', { tab_id: 't2', reason: 'fix it' });
      await call(client, 'get_tab_result', { tab_id: 't1' });
      const calls = (tabs.request as ReturnType<typeof vi.fn>).mock.calls;
      expect(calls.map(c => c[1].action)).toEqual(['list', 'read', 'write', 'request', 'result']);
      expect(calls[2][1]).toEqual({ action: 'write', tabUid: 't1', sql: 'SELECT 2', version: 'v1' });
      // The user answers an access request in the chat: a longer timeout than the other calls
      expect(calls[3][2]).toBe(120000);
   });

   it('set_chart forwards only the chart config', async () => {
      const { client, tabs } = await connect(async () => ({ applied: true }));
      const r = await call(client, 'set_chart', { tab_id: 't1', type: 'line', x: 'mese', y: ['totale'], series_by: 'negozio' });
      expect(tabs.request).toHaveBeenCalledWith('w1', {
         action: 'chart',
         tabUid: 't1',
         chart: { v: 1, type: 'line', x: 'mese', y: ['totale'], seriesBy: 'negozio' }
      }, undefined);
      expect(JSON.parse(r.text)).toEqual({ applied: true });
   });

   it('set_chart passes the stacked, horizontal and area flags when on', async () => {
      const { client, tabs } = await connect(async () => ({ applied: true }));
      await call(client, 'set_chart', { tab_id: 't1', type: 'bar', x: 'a', y: ['b', 'c'], stacked: true, horizontal: true, area: false });
      expect(tabs.request).toHaveBeenCalledWith('w1', {
         action: 'chart',
         tabUid: 't1',
         chart: { v: 1, type: 'bar', x: 'a', y: ['b', 'c'], stacked: true, horizontal: true }
      }, undefined);
   });

   it('set_chart refuses an empty Y or an unknown type', async () => {
      const { client, tabs } = await connect(async () => ({}));
      expect((await call(client, 'set_chart', { tab_id: 't1', type: 'line', x: 'a', y: [] })).isError).toBe(true);
      expect((await call(client, 'set_chart', { tab_id: 't1', type: 'radar', x: 'a', y: ['b'] })).isError).toBe(true);
      expect(tabs.request).not.toHaveBeenCalled();
   });

   it('set_chart refused when policy is off', async () => {
      const { client, tabs } = await connect(async () => ({}), { preset: 'off' });
      expect((await call(client, 'set_chart', { tab_id: 't1', type: 'bar', x: 'a', y: ['b'] })).isError).toBe(true);
      expect(tabs.request).not.toHaveBeenCalled();
   });

   it('refuses sql over the size cap', async () => {
      const { client, tabs } = await connect(async () => ({}));
      const r = await call(client, 'open_query_tab', { sql: 'x'.repeat(200001) });
      expect(r).toEqual({ isError: true, text: 'SQL too long (max 200000 characters).' });
      expect(tabs.request).not.toHaveBeenCalled();
   });

   it('bridge error becomes a refusal', async () => {
      const { client } = await connect(async () => {
         throw new Error('Too many AI tabs open (5): reuse one with write_to_tab.');
      });
      expect(await call(client, 'open_query_tab', { sql: 'SELECT 1' }))
         .toEqual({ isError: true, text: 'Too many AI tabs open (5): reuse one with write_to_tab.' });
   });

   it('tools refused when policy is off', async () => {
      const { client, tabs } = await connect(async () => ({}), { preset: 'off' });
      expect((await call(client, 'open_query_tab', { sql: 'SELECT 1' })).isError).toBe(true);
      expect(tabs.request).not.toHaveBeenCalled();
   });

   it('instructions name only registered tools', () => {
      // Tool-like names (verb_object); parameter names such as preview_sql are not tools
      const mentioned = ANTARES_MCP_INSTRUCTIONS.match(/\b(?:list|search|describe|open|write|propose|suggest|get|run|explain)_[a-z_]+\b/g) ?? [];
      expect(mentioned.filter(name => !ANTARES_TOOL_NAMES.includes(name))).toEqual([]);
   });

   it('parses OpenCode titles', () => {
      expect(parseAntaresToolName('antares_open_query_tab')).toBe('open_query_tab');
      expect(parseAntaresToolName('antares_list_schemas')).toBe('list_schemas');
   });
});
