import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  and,
  desc,
  eq,
  inventory,
  inventoryBatches,
  inventoryMovements,
  productAliases,
  productCategories,
  products,
  supplierProducts,
  suppliers,
  auditLogs,
} from '@dukaanmitra/database';
import {
  createBatchSchema,
  daysUntilExpiryKolkata,
  getKolkataTodayDateString,
  productUnitSchema,
} from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const createProductSchema = z.object({
  categoryId: z.string().uuid(),
  sku: z.string().min(2).max(40),
  name: z.string().min(2).max(120),
  brand: z.string().max(80).optional(),
  unit: productUnitSchema,
  packSize: z.string().max(40).optional(),
  pricePaise: z.number().int().min(0),
  gstRateBps: z.number().int().min(0).max(2800).default(0),
  initialStock: z.number().int().min(0).default(0),
  reorderLevel: z.number().int().min(0).default(5),
  reorderQuantity: z.number().int().min(1).default(20),
  supplierId: z.string().uuid().optional(),
  aliases: z.array(z.string().min(1)).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional(),
  batchNumber: z.string().max(60).optional(),
  costPricePaise: z.number().int().min(0).optional(),
});

const updateProductSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  brand: z.string().max(80).optional(),
  packSize: z.string().max(40).optional(),
  pricePaise: z.number().int().min(0).optional(),
  gstRateBps: z.number().int().min(0).max(2800).optional(),
  reorderLevel: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

const adjustInventorySchema = z.object({
  deltaQuantity: z.number().int().refine((v) => v !== 0, 'Must be non-zero'),
  reason: z.string().min(2).max(200),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional(),
  batchNumber: z.string().max(60).optional(),
  costPricePaise: z.number().int().min(0).optional(),
});

export async function inventoryRoutes(app: FastifyInstance): Promise<void> {
  app.get('/inventory/categories', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const categories = await app.dbConn.db
      .select()
      .from(productCategories)
      .where(eq(productCategories.storeId, storeId));
    return { categories };
  });

  app.get('/inventory', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { query = '', categoryId, lowStockOnly, filter } = request.query as {
      query?: string;
      categoryId?: string;
      lowStockOnly?: string;
      filter?: 'all' | 'near_expiry' | 'expired' | 'slow_moving' | 'active_offers';
    };

    let items = await app.services.inventory.searchProducts({
      storeId,
      query,
      limit: 150,
    });

    if (categoryId) {
      items = items.filter((i) => i.categoryId === categoryId);
    }
    if (lowStockOnly === 'true') {
      items = items.filter((i) => i.quantityOnHand <= i.reorderLevel);
    }

    const spRows = await app.dbConn.db
      .select({
        productId: supplierProducts.productId,
        supplierId: suppliers.id,
        supplierName: suppliers.name,
        supplierPhone: suppliers.phone,
        isPreferred: supplierProducts.isPreferred,
      })
      .from(supplierProducts)
      .innerJoin(suppliers, eq(supplierProducts.supplierId, suppliers.id))
      .where(and(eq(supplierProducts.storeId, storeId), eq(suppliers.isActive, true)))
      .orderBy(desc(supplierProducts.isPreferred));

    const supplierMap = new Map<
      string,
      { supplierId: string; supplierName: string; supplierPhone: string }
    >();
    for (const r of spRows) {
      if (!supplierMap.has(r.productId)) {
        supplierMap.set(r.productId, {
          supplierId: r.supplierId,
          supplierName: r.supplierName,
          supplierPhone: r.supplierPhone,
        });
      }
    }

    const [promoSnap, promoEval] = await Promise.all([
      app.services.promotion.getStorePromotionSnapshot({ storeId }),
      app.services.promotion.evaluateCartPromotions({ storeId, items: [] }),
    ]);

    const batchesByProduct = new Map<string, typeof promoSnap.batchRows>();
    for (const b of promoSnap.batchRows) {
      const arr = batchesByProduct.get(b.productId) ?? [];
      arr.push(b);
      batchesByProduct.set(b.productId, arr);
    }

    const nearOfferMap = new Map(promoEval.nearExpiryOffers.map((o) => [o.productId, o]));
    const slowOfferMap = new Map(promoEval.slowMovingOffers.map((o) => [o.productId, o]));

    let enrichedItems = items.map((item) => {
      const pBatches = (batchesByProduct.get(item.productId) ?? []).map((b) => {
        const exp = b.expiryDate ? String(b.expiryDate).slice(0, 10) : null;
        const daysRemaining = exp ? daysUntilExpiryKolkata(exp, promoSnap.today) : null;
        const isExpired = daysRemaining !== null && daysRemaining < 0;
        const isNearExpiry =
          daysRemaining !== null &&
          daysRemaining >= 0 &&
          daysRemaining <= promoSnap.store.nearExpiryWindowDays &&
          b.quantityAvailable > 0;
        return {
          id: b.id,
          batchNumber: b.batchNumber,
          quantityReceived: b.quantityReceived,
          quantityAvailable: b.quantityAvailable,
          receivedDate: String(b.receivedDate).slice(0, 10),
          expiryDate: exp,
          daysRemaining,
          isExpired,
          isNearExpiry,
          status: isExpired ? 'expired' : b.quantityAvailable <= 0 ? 'depleted' : b.status,
          isOpeningStock: b.isOpeningStock,
        };
      });

      const activeExpBatches = pBatches.filter(
        (b) => !b.isExpired && b.quantityAvailable > 0 && b.expiryDate !== null,
      );
      const nearestExp = activeExpBatches[0] ?? null;
      const expiredBatches = pBatches.filter((b) => b.isExpired && b.quantityAvailable > 0);
      const nearExpiryBatches = pBatches.filter((b) => b.isNearExpiry);
      const nearOffer = nearOfferMap.get(item.productId);
      const slowOffer = slowOfferMap.get(item.productId);

      return {
        ...item,
        supplierId: supplierMap.get(item.productId)?.supplierId ?? null,
        supplierName: supplierMap.get(item.productId)?.supplierName ?? null,
        supplierPhone: supplierMap.get(item.productId)?.supplierPhone ?? null,
        batches: pBatches,
        nearestExpiryDate: nearestExp?.expiryDate ?? null,
        nearestExpiryDaysRemaining: nearestExp?.daysRemaining ?? null,
        nearExpiryBatchCount: nearExpiryBatches.length,
        expiredBatchCount: expiredBatches.length,
        expiredQty: expiredBatches.reduce((s, b) => s + b.quantityAvailable, 0),
        isSlowMoving: promoSnap.slowMovingByProduct.has(item.productId),
        activePromoPricePaise: nearOffer?.promoPricePaise ?? slowOffer?.promoPricePaise ?? null,
        activePromoType: nearOffer
          ? ('near_expiry' as const)
          : slowOffer
            ? ('slow_moving' as const)
            : null,
      };
    });

    if (filter === 'near_expiry') {
      enrichedItems = enrichedItems.filter((i) => i.nearExpiryBatchCount > 0);
    } else if (filter === 'expired') {
      enrichedItems = enrichedItems.filter((i) => i.expiredBatchCount > 0);
    } else if (filter === 'slow_moving') {
      enrichedItems = enrichedItems.filter((i) => i.isSlowMoving);
    } else if (filter === 'active_offers') {
      enrichedItems = enrichedItems.filter((i) => i.activePromoType !== null);
    }

    const summary = await app.services.inventory.getInventorySummary({ storeId });
    return { items: enrichedItems, summary };
  });

  app.post(
    '/inventory/products',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const parsed = createProductSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid product payload', parsed.error.flatten());
      }
      const storeId = request.sessionUser!.storeId;
      const data = parsed.data;

      const created = await app.dbConn.db.transaction(async (tx) => {
        const [prod] = await tx
          .insert(products)
          .values({
            storeId,
            categoryId: data.categoryId,
            sku: data.sku.toUpperCase(),
            name: data.name,
            brand: data.brand ?? null,
            unit: data.unit,
            packSize: data.packSize ?? null,
            pricePaise: data.pricePaise,
            gstRateBps: data.gstRateBps,
          })
          .returning();

        await tx.insert(inventory).values({
          storeId,
          productId: prod!.id,
          quantityOnHand: data.initialStock,
          reorderLevel: data.reorderLevel,
          reorderQuantity: data.reorderQuantity,
        });

        if (data.initialStock > 0) {
          const today = getKolkataTodayDateString();
          const exp = data.expiryDate ? data.expiryDate.slice(0, 10) : null;
          const isExpired = exp !== null && daysUntilExpiryKolkata(exp, today) < 0;
          await tx.insert(inventoryBatches).values({
            storeId,
            productId: prod!.id,
            batchNumber:
              data.batchNumber?.trim() ||
              `INIT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
            quantityReceived: data.initialStock,
            quantityAvailable: data.initialStock,
            receivedDate: today,
            expiryDate: exp,
            costPricePaise: data.costPricePaise ?? null,
            status: isExpired ? 'expired' : 'active',
            isOpeningStock: false,
          });
          if (isExpired) {
            await tx
              .update(inventory)
              .set({ quantityOnHand: 0 })
              .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, prod!.id)));
          }
          await tx.insert(inventoryMovements).values({
            storeId,
            productId: prod!.id,
            deltaQuantity: data.initialStock,
            balanceAfter: isExpired ? 0 : data.initialStock,
            reason: 'restock',
            referenceType: 'initial_creation',
          });
        }

        if (data.aliases && data.aliases.length > 0) {
          await tx.insert(productAliases).values(
            data.aliases.map((alias) => ({
              storeId,
              productId: prod!.id,
              alias: alias.trim().toLowerCase(),
              language: 'hinglish',
            })),
          );
        }

        if (data.supplierId) {
          const [sup] = await tx
            .select({ id: suppliers.id })
            .from(suppliers)
            .where(and(eq(suppliers.id, data.supplierId), eq(suppliers.storeId, storeId), eq(suppliers.isActive, true)))
            .limit(1);
          if (!sup) {
            throw new NotFoundError('Selected supplier not found or inactive in this store');
          }
          await tx.insert(supplierProducts).values({
            storeId,
            supplierId: sup.id,
            productId: prod!.id,
            costPricePaise: Math.round(data.pricePaise * 0.85),
            minOrderQty: data.reorderQuantity,
            isPreferred: true,
          });
        }

        await tx.insert(auditLogs).values({
          storeId,
          actorType: 'owner',
          actorId: request.sessionUser!.userId,
          action: 'PRODUCT_CREATED',
          entityType: 'product',
          entityId: prod!.id,
          metadataJson: { sku: prod!.sku, name: prod!.name },
        });

        return prod!;
      });

      return { product: created };
    },
  );

  app.patch(
    '/inventory/products/:id',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = updateProductSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid product update payload', parsed.error.flatten());
      }
      const storeId = request.sessionUser!.storeId;
      const { reorderLevel, ...productFields } = parsed.data;

      const [updated] = await app.dbConn.db
        .update(products)
        .set({ ...productFields, updatedAt: new Date() })
        .where(and(eq(products.id, id), eq(products.storeId, storeId)))
        .returning();

      if (!updated) throw new NotFoundError('Product not found');

      if (reorderLevel !== undefined) {
        await app.dbConn.db
          .update(inventory)
          .set({ reorderLevel, updatedAt: new Date() })
          .where(and(eq(inventory.productId, id), eq(inventory.storeId, storeId)));
      }

      return { product: updated };
    },
  );

  app.put(
    '/inventory/products/:id/supplier',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const bodySchema = z.object({
        supplierId: z.string().uuid(),
        costPricePaise: z.number().int().min(0).optional(),
        minOrderQty: z.number().int().min(1).optional(),
      });
      const parsed = bodySchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid supplier assignment payload', parsed.error.flatten());
      }
      const storeId = request.sessionUser!.storeId;

      const assignment = await app.dbConn.db.transaction(async (tx) => {
        const [prod] = await tx
          .select({ id: products.id, name: products.name, pricePaise: products.pricePaise })
          .from(products)
          .where(and(eq(products.id, id), eq(products.storeId, storeId)))
          .limit(1);
        if (!prod) throw new NotFoundError('Product not found in this store');

        const [sup] = await tx
          .select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone })
          .from(suppliers)
          .where(
            and(
              eq(suppliers.id, parsed.data.supplierId),
              eq(suppliers.storeId, storeId),
              eq(suppliers.isActive, true),
            ),
          )
          .limit(1);
        if (!sup) throw new NotFoundError('Active supplier not found in this store');

        await tx
          .update(supplierProducts)
          .set({ isPreferred: false })
          .where(and(eq(supplierProducts.storeId, storeId), eq(supplierProducts.productId, prod.id)));

        await tx
          .insert(supplierProducts)
          .values({
            storeId,
            supplierId: sup.id,
            productId: prod.id,
            costPricePaise: parsed.data.costPricePaise ?? Math.round(prod.pricePaise * 0.85),
            minOrderQty: parsed.data.minOrderQty ?? 10,
            isPreferred: true,
          })
          .onConflictDoUpdate({
            target: [supplierProducts.storeId, supplierProducts.supplierId, supplierProducts.productId],
            set: {
              isPreferred: true,
              ...(parsed.data.costPricePaise !== undefined
                ? { costPricePaise: parsed.data.costPricePaise }
                : {}),
              ...(parsed.data.minOrderQty !== undefined
                ? { minOrderQty: parsed.data.minOrderQty }
                : {}),
            },
          });

        await tx.insert(auditLogs).values({
          storeId,
          actorType: 'owner',
          actorId: request.sessionUser!.userId,
          action: 'PRODUCT_SUPPLIER_ASSIGNED',
          entityType: 'product',
          entityId: prod.id,
          metadataJson: {
            productName: prod.name,
            supplierId: sup.id,
            supplierName: sup.name,
          },
        });

        return {
          productId: prod.id,
          productName: prod.name,
          supplierId: sup.id,
          supplierName: sup.name,
          supplierPhone: sup.phone,
        };
      });

      return { assignment };
    },
  );

  app.post(
    '/inventory/:productId/adjust',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const parsed = adjustInventorySchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid inventory adjustment payload', parsed.error.flatten());
      }

      const result = await app.services.inventory.adjustInventory({
        storeId: request.sessionUser!.storeId,
        productId,
        deltaQuantity: parsed.data.deltaQuantity,
        reason: parsed.data.reason,
        actorId: request.sessionUser!.userId,
        actorRole: request.sessionUser!.role,
        expiryDate: parsed.data.expiryDate,
        batchNumber: parsed.data.batchNumber,
        costPricePaise: parsed.data.costPricePaise,
      });

      return { adjustment: result };
    },
  );

  app.get(
    '/inventory/:productId/batches',
    { preHandler: [requireAuth] },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const storeId = request.sessionUser!.storeId;
      const batches = await app.services.batch.listBatches({ storeId, productId });
      return { batches };
    },
  );

  app.post(
    '/inventory/:productId/batches',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const parsed = createBatchSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid batch payload', parsed.error.flatten());
      }
      const created = await app.services.batch.addBatch({
        storeId: request.sessionUser!.storeId,
        productId,
        quantity: parsed.data.quantity,
        batchNumber: parsed.data.batchNumber,
        receivedDate: parsed.data.receivedDate,
        expiryDate: parsed.data.expiryDate,
        costPricePaise: parsed.data.costPricePaise,
        actorId: request.sessionUser!.userId,
      });
      return created;
    },
  );

  app.get(
    '/inventory/:productId/movements',
    { preHandler: [requireAuth] },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const storeId = request.sessionUser!.storeId;

      const [movements, substitutes] = await Promise.all([
        app.dbConn.db
          .select()
          .from(inventoryMovements)
          .where(
            and(
              eq(inventoryMovements.storeId, storeId),
              eq(inventoryMovements.productId, productId),
            ),
          )
          .orderBy(desc(inventoryMovements.createdAt))
          .limit(20),
        app.services.inventory.findSubstitutes({ storeId, productId, requestedQty: 1 }),
      ]);

      return { movements, substitutes: substitutes.substitutes };
    },
  );

  app.get('/inventory/alerts', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { status } = request.query as { status?: string };
    const alerts = await app.services.inventory.listAlerts({ storeId, status });
    return { alerts };
  });

  app.post(
    '/inventory/alerts/:id/acknowledge',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const alert = await app.services.inventory.acknowledgeAlert({
        storeId: request.sessionUser!.storeId,
        alertId: id,
        actorId: request.sessionUser!.userId,
      });
      return { alert };
    },
  );

  app.post(
    '/inventory/:productId/resolve-image',
    { preHandler: [requireAuth] },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const body = (request.body ?? {}) as { forceRefresh?: boolean };
      const image = await app.services.images.resolveProductImage({
        storeId: request.sessionUser!.storeId,
        productId,
        forceRefresh: body.forceRefresh,
      });
      return { image };
    },
  );

  app.patch(
    '/inventory/:productId/image',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { productId } = request.params as { productId: string };
      const schema = z.object({ imageUrl: z.string().url() });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Valid imageUrl is required', parsed.error.flatten());
      }
      const product = await app.services.images.setManualProductImage({
        storeId: request.sessionUser!.storeId,
        productId,
        imageUrl: parsed.data.imageUrl,
      });
      return { product };
    },
  );

  app.post(
    '/inventory/enrich-images',
    { preHandler: [requireAuth] },
    async (request) => {
      const updatedCount = await app.services.images.enrichMissingImagesForStore(
        request.sessionUser!.storeId,
        12,
      );
      return { updatedCount };
    },
  );
}
