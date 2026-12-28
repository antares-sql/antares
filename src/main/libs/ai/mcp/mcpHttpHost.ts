import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as crypto from 'crypto';
import * as http from 'http';
import { AddressInfo, Socket } from 'net';

import { ANTARES_MCP_NAME, createAntaresMcpServer, McpSessionContext } from './antaresMcpServer';

export interface McpEndpoint {
   url: string;
   token: string;
   close (): Promise<void>;
}

const MCP_PATH = '/mcp';

const sameToken = (header: string | undefined, token: string) => {
   const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
   if (!match) return false;
   const given = Buffer.from(match[1]);
   const expected = Buffer.from(token);
   return given.length === expected.length && crypto.timingSafeEqual(given, expected);
};

function reply (res: http.ServerResponse, status: number, message: string) {
   res.writeHead(status, { 'content-type': 'application/json' });
   res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message }, id: null }));
}

/** The details stay in the log of the app: the agent gets a generic message */
function logError (error: unknown) {
   import('electron-log/main').then(({ default: log }) => log.error('MCP server:', error)).catch((): null => null);
}

/**
 * Serves the Antares MCP server of one agent session over Streamable HTTP on 127.0.0.1 (random port).
 * Any local process could reach the port: every request needs the session's bearer token,
 * and a Host header other than loopback is refused (DNS rebinding from a web page).
 */
export async function startMcpHttpHost (ctx: McpSessionContext): Promise<McpEndpoint> {
   const token = crypto.randomBytes(32).toString('hex');
   const sockets = new Set<Socket>();
   let allowedHosts: string[] = [];

   const server = http.createServer(async (req, res) => {
      if (!allowedHosts.includes(String(req.headers.host).toLowerCase())) return reply(res, 403, 'Forbidden host');
      if (!sameToken(req.headers.authorization, token)) return reply(res, 401, 'Unauthorized');

      try {
         if (new URL(req.url ?? '/', 'http://127.0.0.1').pathname !== MCP_PATH) return reply(res, 404, 'Not found');

         // Stateless mode: a server and a transport per request (the reader cache lives in ctx and is shared)
         const mcp = createAntaresMcpServer(ctx);
         const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
         res.on('close', () => {
            transport.close().catch((): void => undefined);
            mcp.close().catch((): void => undefined);
         });

         await mcp.connect(transport);
         await transport.handleRequest(req, res);
      }
      catch (err) {
         logError(err);
         if (!res.headersSent) reply(res, 500, 'Internal error');
      }
   });

   server.on('connection', socket => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
   });

   await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
   });

   const { port } = server.address() as AddressInfo;
   allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];

   let closing: Promise<void> | null = null;

   return {
      url: `http://127.0.0.1:${port}${MCP_PATH}`,
      token,
      close () {
         if (!closing) {
            closing = new Promise<void>(resolve => {
               server.close(() => resolve());
               for (const socket of sockets) socket.destroy();
            });
         }
         return closing;
      }
   };
}

/** Entry for `mcpServers` of ACP `session/new` */
export const toAcpMcpServer = (ep: McpEndpoint) => ({
   type: 'http' as const,
   name: ANTARES_MCP_NAME,
   url: ep.url,
   headers: [{ name: 'Authorization', value: `Bearer ${ep.token}` }]
});
