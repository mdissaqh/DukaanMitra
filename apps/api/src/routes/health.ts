import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    let dbOk = false;
    try {
      dbOk = await app.dbConn.healthCheck();
    } catch (err) {
      app.log.error({ err }, 'Database health check failed');
    }

    const status = dbOk ? 'ok' : 'degraded';
    return reply.status(dbOk ? 200 : 503).send({
      status,
      service: 'dukaanmitra-api',
      version: '0.1.0',
      database: dbOk ? 'connected' : 'disconnected',
      socketioClients: app.socketService.getConnectedCount(),
      model: app.env.GEMINI_MODEL,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });
}
