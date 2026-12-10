import type { FastifyInstance } from 'fastify';
import { eq, sql, userRoles, users, auditLogs } from '@dukaanmitra/database';
import { requireAuth } from '../middleware/auth.js';

export async function sellersRoutes(app: FastifyInstance): Promise<void> {
  app.get('/sellers', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;

    const staffRows = await app.dbConn.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        role: userRoles.role,
      })
      .from(users)
      .innerJoin(userRoles, eq(users.id, userRoles.userId))
      .where(eq(users.storeId, storeId));

    const activityCounts = await app.dbConn.db
      .select({
        actorId: auditLogs.actorId,
        actionsCount: sql<number>`count(*)::int`,
      })
      .from(auditLogs)
      .where(eq(auditLogs.storeId, storeId))
      .groupBy(auditLogs.actorId);

    const countMap = new Map(activityCounts.map((a) => [a.actorId, a.actionsCount]));

    return {
      sellers: staffRows.map((s) => ({
        ...s,
        actionsHandled: countMap.get(s.id) ?? 0,
      })),
    };
  });
}
