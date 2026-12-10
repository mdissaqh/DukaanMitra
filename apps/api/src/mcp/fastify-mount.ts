import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ForbiddenError } from '../lib/errors.js';

export function mountMcpServerRoute(
  app: FastifyInstance,
  path: string,
  createServer: () => McpServer,
  internalSecret: string,
): void {
  const sessions = new Map<string, { transport: StreamableHTTPServerTransport; server: McpServer }>();

  const handler = async (request: FastifyRequest, reply: FastifyReply) => {
    // Prevent direct browser calls to privileged MCP endpoints
    const providedSecret = request.headers['x-mcp-internal-secret'];
    if (providedSecret !== internalSecret) {
      throw new ForbiddenError('Direct external access to MCP endpoints is not permitted');
    }

    const sessionId = request.headers['mcp-session-id'] as string | undefined;

    if (sessionId && sessions.has(sessionId)) {
      const entry = sessions.get(sessionId)!;
      await entry.transport.handleRequest(request.raw, reply.raw, request.body);
      reply.hijack();
      return;
    }

    if (request.method === 'POST') {
      const server = createServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sid) => {
          sessions.set(sid, { transport, server });
        },
        onsessionclosed: (sid) => {
          sessions.delete(sid);
        },
      });

      transport.onclose = () => {
        if (transport.sessionId) {
          sessions.delete(transport.sessionId);
        }
      };

      await server.connect(transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
      reply.hijack();
      return;
    }

    return reply.status(400).send({ error: 'Missing or invalid mcp-session-id' });
  };

  app.route({
    method: ['GET', 'POST', 'DELETE'],
    url: path,
    handler,
  });

  app.addHook('onClose', async () => {
    for (const entry of sessions.values()) {
      await entry.transport.close();
      await entry.server.close();
    }
    sessions.clear();
  });
}
