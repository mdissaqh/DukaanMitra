import { buildApp } from './app.js';
import { McpClientManager } from './mcp/client/manager.js';

async function start() {
  const app = await buildApp();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down DukaanMitra API gracefully...');
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await app.listen({ port: app.env.PORT, host: app.env.HOST });
    const origin = `http://${app.env.HOST}:${app.env.PORT}`;
    const mcpClient = new McpClientManager(origin, app.env.SESSION_SECRET);
    await mcpClient.connectAll();
    app.mcpClientManager = mcpClient;
    app.log.info(
      { discoveredTools: mcpClient.getDiscoveredTools().length },
      `DukaanMitra API + 4 MCP servers listening on ${origin}`,
    );
  } catch (err) {
    app.log.error({ err }, 'Failed to start server');
    process.exit(1);
  }
}

start();
