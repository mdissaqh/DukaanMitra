import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { customers } from '@dukaanmitra/database';
import { ValidationError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';

const createCustomerSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(8).max(20),
  nickname: z.string().max(60).optional(),
  preferredLanguage: z.enum(['hinglish', 'hindi', 'english']).default('hinglish'),
  notes: z.string().max(300).optional(),
});

export async function customerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/customers', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { query = '' } = request.query as { query?: string };
    const list = await app.services.customer.searchCustomers({
      storeId,
      query,
      limit: 50,
    });
    return { customers: list };
  });

  app.get('/customers/:id', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    const storeId = request.sessionUser!.storeId;

    const [profile, history, preferences, memorySummary] = await Promise.all([
      app.services.customer.getCustomerProfile({ storeId, customerId: id }),
      app.services.customer.getPurchaseHistory({ storeId, customerId: id, limit: 20 }),
      app.services.customer.getCustomerPreferences({ storeId, customerId: id }),
      app.services.customer.getCustomerMemorySummary({ storeId, customerId: id }),
    ]);

    return { customer: profile, history, preferences, memorySummary };
  });

  app.post('/customers', { preHandler: [requireAuth] }, async (request) => {
    const parsed = createCustomerSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid customer payload', parsed.error.flatten());
    }
    const storeId = request.sessionUser!.storeId;
    const [created] = await app.dbConn.db
      .insert(customers)
      .values({
        storeId,
        ...parsed.data,
      })
      .returning();

    return { customer: created };
  });

  app.get('/customers/:id/insights', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    return app.services.customer.getCustomerInsights({
      storeId: request.sessionUser!.storeId,
      customerId: id,
    });
  });

  app.post('/customers/:id/preferences', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    const schema = z.object({
      preferenceType: z.enum(['usual_item', 'brand', 'dietary', 'delivery', 'communication']),
      key: z.string().min(1).max(60),
      value: z.string().min(1).max(200),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid preference payload', parsed.error.flatten());
    }
    const preference = await app.services.customer.updateCustomerPreference({
      storeId: request.sessionUser!.storeId,
      customerId: id,
      ...parsed.data,
    });
    return { preference };
  });

  app.delete(
    '/customers/:id/preferences/:prefId',
    { preHandler: [requireAuth] },
    async (request) => {
      const { id, prefId } = request.params as { id: string; prefId: string };
      const deleted = await app.services.customer.deleteCustomerPreference({
        storeId: request.sessionUser!.storeId,
        customerId: id,
        preferenceId: prefId,
      });
      return { deleted };
    },
  );
}
