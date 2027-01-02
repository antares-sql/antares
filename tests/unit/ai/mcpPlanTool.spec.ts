/**
 * explain_query: the estimated plan of a query for the agent. Never run, never measured, one statement that reads,
 * on no tab of the user; values removed, nothing about hidden tables.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';

import { AiConnectionPolicy } from '../../../src/common/interfaces/ai';
import { QueryPlan } from '../../../src/common/interfaces/explain';
import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { PLAN_TOOL_NAMES } from '../../../src/common/libs/aiToolNames';
import { createAntaresMcpServer } from '../../../src/main/libs/ai/mcp/antaresMcpServer';
import { ANTARES_MCP_INSTRUCTIONS } from '../../../src/main/libs/ai/mcp/instructions';
import { fakeReader } from './fakeReader';

const PLAN: QueryPlan = {
   analyzed: false,
   root: {
      operation: 'Seq Scan',
      object: 'orders o',
      estimatedRows: 10,
      cost: 35.5,
      details: [{ label: 'Filter', value: '(status = \'shipped\')' }],
      children: []
   }
};

async function connect (policy: Partial<AiConnectionPolicy> = { preset: 'development' }, plan: QueryPlan = PLAN, withExplain = true, attached: string[] = []) {
   const explain = vi.fn(async () => plan);
   const server = createAntaresMcpServer({
      connectionName: 'Shop DB',
      reader: { ...fakeReader([{ schema: 'shop', name: 'orders', type: 'table', comment: '', columns: [], indexes: [], foreignKeys: [], ddl: null }]), attachedDatabases: async () => attached },
      policy: resolveAiPolicy(policy),
      defaultSchema: 'shop',
      ...(withExplain ? { explain } : {})
   });
   const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
   const client = new Client({ name: 'test', version: '1.0.0' });
   await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
   return { client, explain };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (client: Client, args: Record<string, unknown>): Promise<{ isError?: boolean; text: string; json: any }> => {
   const result = await client.callTool({ name: 'explain_query', arguments: args }) as { isError?: boolean; content: { type: string; text: string }[] };
   const text = result.content[0].text;
   let json: unknown = null;
   try {
      json = JSON.parse(text);
   }
   catch (_) {}
   return { isError: result.isError, text, json };
};

describe('explain_query', () => {
   it('is offered only when the engine has plans', async () => {
      const names = async (withExplain: boolean) => (await (await connect(undefined, PLAN, withExplain)).client.listTools()).tools.map(tool => tool.name);
      expect(await names(true)).toEqual(expect.arrayContaining([...PLAN_TOOL_NAMES]));
      expect(await names(false)).not.toContain('explain_query');
   });

   it('gives the estimated plan without values, in the selected schema', async () => {
      const { client, explain } = await connect();
      const { isError, json } = await call(client, { sql: 'SELECT * FROM orders o WHERE status = \'shipped\';' });
      expect(isError).toBeFalsy();
      expect(explain).toHaveBeenCalledWith('SELECT * FROM orders o WHERE status = \'shipped\'', 'shop');
      expect(json.root).toEqual({ operation: 'Seq Scan', object: 'orders o', estimatedRows: 10, cost: 35.5, details: { Filter: '(status = ?)' } });
      expect(json.analyzed).toBe(false);
   });

   it('refuses changes, several statements and a written EXPLAIN, without asking the database', async () => {
      const { client, explain } = await connect();
      for (const sql of ['DELETE FROM orders', 'SELECT 1; DROP TABLE orders', 'SELECT 1 -- x\r; DROP TABLE orders', 'EXPLAIN ANALYZE SELECT * FROM orders', 'WITH d AS (DELETE FROM orders RETURNING *) SELECT * FROM d', '  '])
         expect((await call(client, { sql })).isError, sql).toBe(true);
      expect(explain).not.toHaveBeenCalled();
   });

   it('refuses an unknown schema and a connection with AI off', async () => {
      const { client, explain } = await connect();
      expect((await call(client, { sql: 'SELECT 1', schema: 'other' })).isError).toBe(true);
      const off = await connect({ preset: 'off' });
      expect((await call(off.client, { sql: 'SELECT 1' })).isError).toBe(true);
      expect(explain).not.toHaveBeenCalled();
      expect(off.explain).not.toHaveBeenCalled();
   });

   it('says nothing of a hidden table, named in the query or read by the plan (a view on it)', async () => {
      const { client, explain } = await connect({ preset: 'development', excludedTables: ['shop.orders'] });
      const named = await call(client, { sql: 'SELECT * FROM shop.orders' });
      expect(named.isError).toBe(true);
      expect(explain).not.toHaveBeenCalled();
      const viaView = await call(client, { sql: 'SELECT * FROM v_sales' });
      expect(viaView.isError).toBe(true);
      expect(viaView.text).not.toContain('Seq Scan');
   });

   it('gives nothing when the plan reads an object it cannot place (an alias inside a view, maybe of a hidden table)', async () => {
      const viaView: QueryPlan = { analyzed: false, root: { operation: 'Full table scan', object: 'x', details: [], children: [] } };
      const { client } = await connect({ preset: 'development', excludedTables: ['shop.salaries'] }, viaView);
      const result = await call(client, { sql: 'SELECT * FROM v_sales' });
      expect(result.isError).toBe(true);
      expect(result.text).not.toContain('Full table scan');
      // A table the agent sees, with the alias of the query
      const { client: visible } = await connect(undefined, { analyzed: false, root: { operation: 'Full table scan', object: 'O', details: [], children: [] } });
      expect((await call(visible, { sql: 'SELECT * FROM orders o' })).isError).toBeFalsy();
   });

   it('an error naming a hidden table is not passed on (Did you mean, HINT)', async () => {
      const { client, explain } = await connect({ preset: 'development', excludedTables: ['shop.secret'] });
      explain.mockRejectedValueOnce(new Error('Catalog Error: Table with name secre does not exist!\nDid you mean "secret"?'));
      const result = await call(client, { sql: 'SELECT * FROM secre' });
      expect(result.isError).toBe(true);
      expect(result.text).not.toMatch(/secret/i);
   });

   it('refuses the tables of attached databases, before asking the database (they belong to other connections)', async () => {
      const { client, explain } = await connect(undefined, PLAN, true, ['pgprod']);
      for (const sql of ['SELECT * FROM pgprod.public.users', 'SELECT * FROM "PGPROD".users'])
         expect((await call(client, { sql })).isError, sql).toBe(true);
      expect(explain).not.toHaveBeenCalled();
   });

   it('passes on the error of the database', async () => {
      const { client, explain } = await connect();
      explain.mockRejectedValueOnce(new Error('relation "nope" does not exist'));
      const { isError, text } = await call(client, { sql: 'SELECT * FROM nope' });
      expect(isError).toBe(true);
      expect(text).toContain('does not exist');
   });

   it('is named in the instructions', () => {
      expect(ANTARES_MCP_INSTRUCTIONS).toContain('explain_query');
   });
});
