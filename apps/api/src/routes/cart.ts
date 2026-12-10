import type { FastifyInstance } from 'fastify';
import { and, eq, conversations } from '@dukaanmitra/database';
import { cartMutateSchema } from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';

export async function cartRoutes(app: FastifyInstance): Promise<void> {
  app.get('/cart/:conversationId', { preHandler: [requireAuth] }, async (request) => {
    const { conversationId } = request.params as { conversationId: string };
    const storeId = request.sessionUser!.storeId;

    const cart = await app.services.cart.getCart({ storeId, conversationId });
    return { cart };
  });

  app.post('/cart/:conversationId/mutate', { preHandler: [requireAuth] }, async (request) => {
    const { conversationId } = request.params as { conversationId: string };
    const parsed = cartMutateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid cart mutation payload', parsed.error.flatten());
    }

    const storeId = request.sessionUser!.storeId;
    const [conv] = await app.dbConn.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.storeId, storeId)))
      .limit(1);

    if (!conv) throw new NotFoundError('Conversation not found');

    const cart = await app.services.cart.mutateCart({
      storeId,
      conversationId,
      customerId: conv.customerId ?? undefined,
      ...parsed.data,
    });

    return { cart };
  });

  app.delete('/cart/:conversationId', { preHandler: [requireAuth] }, async (request) => {
    const { conversationId } = request.params as { conversationId: string };
    const cart = await app.services.cart.clearCart({
      storeId: request.sessionUser!.storeId,
      conversationId,
    });
    return { cart };
  });
}
