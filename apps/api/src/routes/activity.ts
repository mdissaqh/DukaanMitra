import type { FastifyInstance } from 'fastify';
import {
  desc,
  eq,
  agentRuns,
  auditLogs,
  inventoryMovements,
  products,
} from '@dukaanmitra/database';
import { requireAuth } from '../middleware/auth.js';

export async function activityRoutes(app: FastifyInstance): Promise<void> {
  app.get('/activity/mcp', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const logs = await app.mcpObservability.listRecentActivity(storeId, 50);
    return {
      activities: logs.map((l) => ({
        id: l.id,
        server: l.mcpServer,
        toolName: l.toolName,
        ok: l.ok,
        durationMs: l.durationMs,
        inputSummary: l.inputJson,
        outputSummary: l.outputJson,
        errorMessage: l.errorMessage,
        createdAt: l.createdAt,
      })),
    };
  });

  app.get('/activity', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const db = app.dbConn.db;

    const [mcpLogs, runs, movements, audits] = await Promise.all([
      app.mcpObservability.listRecentActivity(storeId, 40),
      db
        .select()
        .from(agentRuns)
        .where(eq(agentRuns.storeId, storeId))
        .orderBy(desc(agentRuns.createdAt))
        .limit(30),
      db
        .select({
          id: inventoryMovements.id,
          productId: inventoryMovements.productId,
          productName: products.name,
          deltaQuantity: inventoryMovements.deltaQuantity,
          balanceAfter: inventoryMovements.balanceAfter,
          reason: inventoryMovements.reason,
          createdAt: inventoryMovements.createdAt,
        })
        .from(inventoryMovements)
        .innerJoin(products, eq(inventoryMovements.productId, products.id))
        .where(eq(inventoryMovements.storeId, storeId))
        .orderBy(desc(inventoryMovements.createdAt))
        .limit(30),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.storeId, storeId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(30),
    ]);

    const timeline = [
      ...runs.map((r) => ({
        id: `run-${r.id}`,
        kind: 'agent_run' as const,
        title: `Mithu (${r.personalityMode})`,
        detail: `${r.model} • ${r.status}${r.latencyMs ? ` (${r.latencyMs}ms)` : ''}`,
        createdAt: r.createdAt,
      })),
      ...movements.map((m) => ({
        id: `mov-${m.id}`,
        kind: 'inventory_movement' as const,
        title: `${m.productName} (${m.deltaQuantity > 0 ? `+${m.deltaQuantity}` : m.deltaQuantity})`,
        detail: `Reason: ${m.reason} • Balance: ${m.balanceAfter}`,
        createdAt: m.createdAt,
      })),
      ...audits.map((a) => ({
        id: `aud-${a.id}`,
        kind: 'audit' as const,
        title: a.action,
        detail: `${a.actorType} • ${a.entityType}`,
        createdAt: a.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 40);

    return {
      mcpLogs: mcpLogs.map((l) => ({
        id: l.id,
        server: l.mcpServer,
        toolName: l.toolName,
        ok: l.ok,
        durationMs: l.durationMs,
        inputSummary: l.inputJson,
        outputSummary: l.outputJson,
        errorMessage: l.errorMessage,
        createdAt: l.createdAt,
      })),
      agentRuns: runs,
      inventoryMovements: movements,
      auditLogs: audits,
      timeline,
    };
  });
}
