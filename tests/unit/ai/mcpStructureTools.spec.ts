import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';

import { AiConnectionPolicy } from '../../../src/common/interfaces/ai';
import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { HELP_TOOL_NAMES, STRUCTURE_TOOL_NAMES } from '../../../src/common/libs/aiToolNames';
import { createAntaresMcpServer } from '../../../src/main/libs/ai/mcp/antaresMcpServer';
import { AiTableDescription } from '../../../src/main/libs/ai/mcp/structureReader';
import { fakeReader } from './fakeReader';

const table = (name: string, extra: Partial<AiTableDescription> = {}): AiTableDescription => ({
   schema: 'shop',
   name,
   type: 'table',
   comment: '',
   columns: [{ name: 'id', type: 'INT', nullable: false, default: null, key: 'pri', comment: '' }],
   indexes: [],
   foreignKeys: [],
   ddl: null,
   ...extra
});

const tables = [
   table('users'),
   table('orders_archive', { comment: 'customer orders' }),
   table('big', { ddl: 'x'.repeat(50000) }),
   ...Array.from({ length: 247 }, (_, i) => table(`t${String(i).padStart(3, '0')}`))
];

async function connect (policy: Partial<AiConnectionPolicy> = { preset: 'development' }) {
   const server = createAntaresMcpServer({
      connectionName: 'Shop DB',
      reader: fakeReader(tables),
      policy: resolveAiPolicy(policy),
      defaultSchema: 'shop'
   });
   const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
   const client = new Client({ name: 'test', version: '1.0.0' });
   await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
   return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ isError?: boolean; text: string; json: any }> => {
   const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { type: string; text: string }[] };
   const text = result.content[0].text;
   let json: unknown = null;
   try {
      json = JSON.parse(text);
   }
   catch (_) {}
   return { isError: result.isError, text, json };
};

const OFF = 'AI access is disabled for this connection. Ask the user to enable it in the connection\'s AI settings.';

describe('Antares MCP structure tools', () => {
   it('exposes the structure tools', async () => {
      const client = await connect();
      const { tools } = await client.listTools();
      expect(tools.map(t => t.name).sort()).toEqual([...STRUCTURE_TOOL_NAMES, ...HELP_TOOL_NAMES].sort());
   });

   it('lists only the session connection without credentials', async () => {
      const { json, text } = await call(await connect(), 'list_connections');
      expect(json).toEqual([{ name: 'Shop DB', engine: 'pg', version: 'PostgreSQL 16' }]);
      expect(text).not.toMatch(/password|host|user/i);
   });

   it('lists schemas with the default', async () => {
      const { json } = await call(await connect(), 'list_schemas');
      expect(json).toEqual({ schemas: ['shop'], default: 'shop' });
   });

   it('search pages and clamps limit', async () => {
      const { json } = await call(await connect(), 'search_tables', { limit: 500 });
      expect(json.total).toBe(250);
      expect(json.tables).toHaveLength(200);
      const next = await call(await connect(), 'search_tables', { offset: 200, limit: 100 });
      expect(next.json.tables).toHaveLength(50);
   });

   it('search matches comments', async () => {
      const { json } = await call(await connect(), 'search_tables', { query: 'CUSTOMER' });
      expect(json.tables.map((t: { name: string }) => t.name)).toEqual(['orders_archive']);
   });

   it('describes a table', async () => {
      const { json, isError } = await call(await connect(), 'describe_table', { schema: 'shop', table: 'users' });
      expect(isError).toBeFalsy();
      expect(json.columns[0].name).toBe('id');
   });

   it('describe excluded table answers not found', async () => {
      const client = await connect({ preset: 'development', excludedTables: ['shop.users'] });
      const result = await call(client, 'describe_table', { schema: 'shop', table: 'users' });
      expect(result.isError).toBe(true);
      expect(result.text).toBe('Table `shop.users` not found. Use search_tables to list available tables.');
      const search = await call(client, 'search_tables', { query: 'users' });
      expect(search.json.total).toBe(0);
   });

   it('unknown schema is refused', async () => {
      const result = await call(await connect(), 'search_tables', { schema: 'nope' });
      expect(result.isError).toBe(true);
      expect(result.text).toBe('Schema `nope` not found. Use list_schemas.');
   });

   it('refuses everything when policy is off', async () => {
      const client = await connect({ preset: 'off' });
      for (const [name, args] of [
         ['list_connections', {}],
         ['list_schemas', {}],
         ['search_tables', {}],
         ['describe_table', { schema: 'shop', table: 'users' }]
      ] as const) {
         const result = await call(client, name, args);
         expect(result.isError).toBe(true);
         expect(result.text).toBe(OFF);
      }
   });

   it('truncates long DDL', async () => {
      const { json } = await call(await connect(), 'describe_table', { schema: 'shop', table: 'big' });
      expect(json.ddl.length).toBeLessThanOrEqual(20000 + '\n-- [truncated by Antares]'.length);
      expect(json.ddl.endsWith('\n-- [truncated by Antares]')).toBe(true);
   });

   it('exposes instructions', async () => {
      const client = await connect();
      expect(client.getInstructions()).toContain('propose_change');
   });
});
