import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as http from 'http';
import { afterEach, describe, expect, it } from 'vitest';

import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { McpEndpoint, startMcpHttpHost, toAcpMcpServer } from '../../../src/main/libs/ai/mcp/mcpHttpHost';
import { fakeReader } from './fakeReader';

const ctx = () => ({
   connectionName: 'Test',
   reader: fakeReader([]),
   policy: resolveAiPolicy({ preset: 'development' }),
   defaultSchema: null as string | null
});

const INIT = JSON.stringify({
   jsonrpc: '2.0',
   id: 1,
   method: 'initialize',
   params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }
});

/** Raw POST with full control of the headers (fetch can't override Host) */
async function post (url: string, headers: Record<string, string>): Promise<number> {
   return (await send(url, headers)).status;
}

function send (url: string, headers: Record<string, string>, path?: string): Promise<{ status: number; body: string }> {
   const u = new URL(url);
   return new Promise((resolve, reject) => {
      const req = http.request({
         host: u.hostname,
         port: u.port,
         path: path ?? u.pathname,
         method: 'POST',
         headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }
      }, res => {
         let body = '';
         res.on('data', chunk => {
            body += chunk;
         });
         res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      req.on('error', reject);
      req.end(INIT);
   });
}

let ep: McpEndpoint;

afterEach(async () => {
   await ep?.close();
   ep = null;
});

describe('MCP HTTP host', () => {
   it('serves tools with the token', async () => {
      ep = await startMcpHttpHost(ctx());
      const client = new Client({ name: 't', version: '1' });
      await client.connect(new StreamableHTTPClientTransport(new URL(ep.url), {
         requestInit: { headers: { Authorization: `Bearer ${ep.token}` } }
      }));
      // Structure tools and get_app_help (no tab bridge here)
      expect((await client.listTools()).tools).toHaveLength(5);
      await client.close();
   });

   it('listens on loopback only', async () => {
      ep = await startMcpHttpHost(ctx());
      expect(new URL(ep.url).hostname).toBe('127.0.0.1');
      expect(ep.token).toMatch(/^[0-9a-f]{64}$/);
   });

   it('rejects missing token', async () => {
      ep = await startMcpHttpHost(ctx());
      expect(await post(ep.url, {})).toBe(401);
   });

   it('rejects wrong token', async () => {
      ep = await startMcpHttpHost(ctx());
      expect(await post(ep.url, { authorization: `Bearer ${'0'.repeat(64)}` })).toBe(401);
      expect(await post(ep.url, { authorization: 'Bearer short' })).toBe(401);
   });

   it('rejects foreign Host header', async () => {
      ep = await startMcpHttpHost(ctx());
      expect(await post(ep.url, { authorization: `Bearer ${ep.token}`, host: 'evil.example' })).toBe(403);
   });

   it('accepts the token on a raw request', async () => {
      ep = await startMcpHttpHost(ctx());
      expect(await post(ep.url, { authorization: `Bearer ${ep.token}` })).toBe(200);
   });

   it('answers an internal error without its details', async () => {
      const broken = { ...ctx(),
         get policy (): never {
            throw new Error('C:\\secret\\path');
         } };
      ep = await startMcpHttpHost(broken);
      const { status, body } = await send(ep.url, { authorization: `Bearer ${ep.token}` });
      expect(status).toBe(500);
      expect(JSON.parse(body).error.message).toBe('Internal error');
      expect(body).not.toContain('secret');
   });

   it('answers also when the address is not valid', async () => {
      ep = await startMcpHttpHost(ctx());
      expect((await send(ep.url, { authorization: `Bearer ${ep.token}` }, '//')).status).toBe(500);
   });

   it('closed host refuses connections', async () => {
      ep = await startMcpHttpHost(ctx());
      const { url, token } = ep;
      await ep.close();
      await expect(post(url, { authorization: `Bearer ${token}` })).rejects.toThrow();
   });

   it('acp entry carries the header', async () => {
      ep = await startMcpHttpHost(ctx());
      expect(toAcpMcpServer(ep)).toEqual({
         type: 'http',
         name: 'antares',
         url: ep.url,
         headers: [{ name: 'Authorization', value: `Bearer ${ep.token}` }]
      });
   });
});
