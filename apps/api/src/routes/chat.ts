import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  and,
  asc,
  desc,
  eq,
  conversations,
  customers,
  messages,
  stores,
} from '@dukaanmitra/database';
import { mithuModeSchema } from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { createRateLimiter } from '../lib/rate-limit.js';
import { requireAuth } from '../middleware/auth.js';

const chatRateLimit = createRateLimiter({ maxRequests: 40, windowMs: 60_000 });

const createConversationSchema = z.object({
  customerId: z.string().uuid().optional(),
  personalityMode: mithuModeSchema.optional(),
  channel: z.enum(['web', 'whatsapp_sim']).default('whatsapp_sim'),
});

const sendMessageSchema = z.object({
  content: z.string().min(1, 'Message cannot be empty').max(2000),
});

const promoSuggestionSchema = z.object({
  customerId: z.string().uuid().optional(),
  cartProductIds: z.array(z.string().uuid()).max(50).default([]),
  excludeProductIds: z.array(z.string().uuid()).max(50).default([]),
  currentProductId: z.string().uuid().optional(),
});

export async function chatRoutes(app: FastifyInstance): Promise<void> {
  app.post('/chat/conversations', { preHandler: [requireAuth] }, async (request) => {
    const parsed = createConversationSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid conversation payload', parsed.error.flatten());
    }

    const storeId = request.sessionUser!.storeId;
    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);

    if (!store) throw new NotFoundError('Store not found');

    if (parsed.data.customerId) {
      const [cust] = await app.dbConn.db
        .select()
        .from(customers)
        .where(and(eq(customers.id, parsed.data.customerId), eq(customers.storeId, storeId)))
        .limit(1);
      if (!cust) throw new NotFoundError('Customer not found in this store');
    }

    const [created] = await app.dbConn.db
      .insert(conversations)
      .values({
        storeId,
        customerId: parsed.data.customerId ?? null,
        channel: parsed.data.channel,
        personalityMode: parsed.data.personalityMode ?? store.mithuMode,
        status: 'active',
      })
      .returning();

    return { conversation: created };
  });

  app.get('/chat/conversations', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const rows = await app.dbConn.db
      .select({
        id: conversations.id,
        customerId: conversations.customerId,
        customerName: customers.name,
        customerPhone: customers.phone,
        channel: conversations.channel,
        personalityMode: conversations.personalityMode,
        status: conversations.status,
        lastMessageAt: conversations.lastMessageAt,
        createdAt: conversations.createdAt,
      })
      .from(conversations)
      .leftJoin(customers, eq(conversations.customerId, customers.id))
      .where(eq(conversations.storeId, storeId))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(30);

    return { conversations: rows };
  });

  app.get('/chat/conversations/:id', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    const storeId = request.sessionUser!.storeId;

    const [conv] = await app.dbConn.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.storeId, storeId)))
      .limit(1);

    if (!conv) throw new NotFoundError('Conversation not found');

    const msgList = await app.dbConn.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), eq(messages.storeId, storeId)))
      .orderBy(asc(messages.createdAt));

    return { conversation: conv, messages: msgList };
  });

  app.post(
    '/chat/conversations/:id/messages',
    { preHandler: [requireAuth, chatRateLimit] },
    async (request) => {
    const { id } = request.params as { id: string };
    const parsed = sendMessageSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid message payload', parsed.error.flatten());
    }

    const storeId = request.sessionUser!.storeId;
    const [conv] = await app.dbConn.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.storeId, storeId)))
      .limit(1);

    if (!conv) throw new NotFoundError('Conversation not found');

    const [userMessage] = await app.dbConn.db
      .insert(messages)
      .values({
        storeId,
        conversationId: conv.id,
        role: 'customer',
        content: parsed.data.content,
      })
      .returning();

    const agentResult = await app.mithuAgent.handleCustomerMessage({
      storeId,
      conversationId: conv.id,
      customerText: parsed.data.content,
    });

    return {
      userMessage,
      ...agentResult,
    };
  });

  app.post(
    '/chat/promo-suggestion',
    { preHandler: [requireAuth, chatRateLimit] },
    async (request) => {
      const parsed = promoSuggestionSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid promo suggestion payload', parsed.error.flatten());
      }
      return app.mithuAgent.generatePromoSuggestion({
        storeId: request.sessionUser!.storeId,
        ...parsed.data,
      });
    },
  );
}
