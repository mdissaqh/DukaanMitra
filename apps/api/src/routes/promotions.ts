import type { FastifyInstance } from 'fastify';
import { createPromotionSchema, updatePromotionSchema } from '@dukaanmitra/shared';
import { ValidationError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export async function promotionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/promotions/offers', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { conversationId } = request.query as { conversationId?: string };

    if (conversationId) {
      const cart = await app.services.cart.getCart({ storeId, conversationId });
      return {
        qualifyingSubtotalPaise: cart.promotions.qualifyingSubtotalPaise,
        nearExpiryMinCartPaise: cart.promotions.nearExpiryMinCartPaise,
        nearExpiryUnlocked: cart.promotions.nearExpiryUnlocked,
        amountToUnlockPaise: cart.promotions.amountToUnlockPaise,
        nearExpiryOffers: cart.promotions.nearExpiryOffers,
        slowMovingOffers: cart.promotions.slowMovingOffers,
      };
    }

    const evaluation = await app.services.promotion.evaluateCartPromotions({
      storeId,
      items: [],
    });

    return {
      qualifyingSubtotalPaise: evaluation.qualifyingSubtotalPaise,
      nearExpiryMinCartPaise: evaluation.nearExpiryMinCartPaise,
      nearExpiryUnlocked: evaluation.nearExpiryUnlocked,
      amountToUnlockPaise: evaluation.amountToUnlockPaise,
      nearExpiryOffers: evaluation.nearExpiryOffers,
      slowMovingOffers: evaluation.slowMovingOffers,
    };
  });

  app.get('/promotions/insights', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const [snapshot, analytics, evaluation] = await Promise.all([
      app.services.promotion.getStorePromotionSnapshot({ storeId }),
      app.services.promotion.getPromotionAnalytics({ storeId }),
      app.services.promotion.evaluateCartPromotions({ storeId, items: [] }),
    ]);

    return {
      storeConfig: {
        nearExpiryOffersEnabled: snapshot.store.nearExpiryOffersEnabled,
        nearExpiryWindowDays: snapshot.store.nearExpiryWindowDays,
        nearExpiryMinCartPaise: snapshot.store.nearExpiryMinCartPaise,
        nearExpiryDefaultDiscountPct: snapshot.store.nearExpiryDefaultDiscountPct,
        slowMovingOffersEnabled: snapshot.store.slowMovingOffersEnabled,
        slowMovingWindowDays: snapshot.store.slowMovingWindowDays,
        slowMovingMaxUnitsSold: snapshot.store.slowMovingMaxUnitsSold,
        slowMovingMinStock: snapshot.store.slowMovingMinStock,
        slowMovingDefaultDiscountPct: snapshot.store.slowMovingDefaultDiscountPct,
      },
      analytics,
      nearExpiryOffers: evaluation.nearExpiryOffers,
      slowMovingOffers: evaluation.slowMovingOffers,
      expiredBatches: snapshot.expiredBatches,
      campaigns: snapshot.campaignRows,
    };
  });

  app.get('/promotions/campaigns', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const snap = await app.services.promotion.getStorePromotionSnapshot({ storeId });
    return { campaigns: snap.campaignRows };
  });

  app.post(
    '/promotions/campaigns',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const parsed = createPromotionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid promotion payload', parsed.error.flatten());
      }
      const campaign = await app.services.promotion.createPromotion({
        storeId: request.sessionUser!.storeId,
        actorId: request.sessionUser!.userId,
        ...parsed.data,
      });
      return { campaign };
    },
  );

  app.patch(
    '/promotions/campaigns/:id',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = updatePromotionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid promotion update payload', parsed.error.flatten());
      }
      const campaign = await app.services.promotion.updatePromotion({
        storeId: request.sessionUser!.storeId,
        promotionId: id,
        patch: parsed.data,
      });
      return { campaign };
    },
  );

  app.delete(
    '/promotions/campaigns/:id',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const deleted = await app.services.promotion.deletePromotion({
        storeId: request.sessionUser!.storeId,
        promotionId: id,
      });
      return { deleted };
    },
  );
}
