/**
 * The AI agent SDKs load in the test runtime (Electron's Node) through the same specifiers
 * the main process uses.
 */
import { agent, client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

describe('AI SDKs', () => {
   it('sdk modules load', () => {
      expect(typeof client).toBe('function');
      expect(typeof agent).toBe('function');
      expect(typeof ndJsonStream).toBe('function');
      expect(PROTOCOL_VERSION).toBe(1);
      expect(typeof McpServer).toBe('function');
      expect(typeof StreamableHTTPServerTransport).toBe('function');
      expect(typeof InMemoryTransport.createLinkedPair).toBe('function');
      expect(typeof Client).toBe('function');
      expect(typeof z.object).toBe('function');
   });
});
