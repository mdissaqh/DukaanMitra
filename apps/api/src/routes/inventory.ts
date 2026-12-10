import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  and,
  desc,
  eq,
  inventory,
  inventoryMovements,
  productAliases,
  productCategories,
  products,
  supplierProducts,
  suppliers,
  auditLogs,
} from '@dukaanmitra/database';
import { productUnitSchema } from '@dukaanmitra/shared';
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
    const { query = '', categoryId, lowStockOnly } = request.query as {
      query?: string;
      categoryId?: string;
      lowStockOnly?: string;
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

    const enrichedItems = items.map((item) => ({
      ...item,
      supplierId: supplierMap.get(item.productId)?.supplierId ?? null,
      supplierName: supplierMap.get(item.productId)?.supplierName ?? null,
      supplierPhone: supplierMap.get(item.productId)?.supplierPhone ?? null,
    }));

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
          await tx.insert(inventoryMovements).values({
            storeId,
            productId: prod!.id,
            deltaQuantity: data.initialStock,
            balanceAfter: data.initialStock,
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
      });

      return { adjustment: result };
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
