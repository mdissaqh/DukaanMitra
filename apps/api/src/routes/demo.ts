import type { FastifyInstance } from 'fastify';
import {
  and,
  eq,
  sql,
  customers,
  customerPreferences,
  customerPurchaseHistory,
  inventory,
  inventoryMovements,
  lowStockAlerts,
  productAliases,
  productCategories,
  products,
  productSubstitutions,
  stores,
  auditLogs,
  conversations,
  orders,
  bills,
  messages,
} from '@dukaanmitra/database';
import { SOCKET_EVENTS } from '@dukaanmitra/shared';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { ensureDemoBatchDistribution } from '../services/demo-batches.js';

export async function demoRoutes(app: FastifyInstance): Promise<void> {
  app.post('/demo/reset', { preHandler: [requireAuth] }, async (request) => {
    if (app.env.NODE_ENV === 'production' || !app.env.ENABLE_DEMO_AUTH) {
      throw new ForbiddenError('Judge demo reset is disabled in production');
    }

    const storeId = request.sessionUser!.storeId;

    const result = await app.dbConn.db.transaction(async (tx) => {
      const [store] = await tx
        .select()
        .from(stores)
        .where(eq(stores.id, storeId))
        .limit(1);
      if (!store) throw new NotFoundError('Store not found');

      // Ensure Biscuits & Snacks category exists
      let [biscuitCat] = await tx
        .select()
        .from(productCategories)
        .where(
          and(
            eq(productCategories.storeId, storeId),
            eq(productCategories.slug, 'biscuits-snacks'),
          ),
        )
        .limit(1);

      if (!biscuitCat) {
        [biscuitCat] = await tx
          .insert(productCategories)
          .values({
            storeId,
            slug: 'biscuits-snacks',
            name: 'Biscuits & Snacks',
            description: 'Biscuits, namkeen & chips',
          })
          .returning();
      }

      // Helper to upsert a demo product + inventory
      const ensureDemoProduct = async (spec: {
        sku: string;
        name: string;
        brand: string;
        packSize: string;
        pricePaise: number;
        gstRateBps: number;
        stockQty: number;
        reorderLevel: number;
        aliases: string[];
      }) => {
        let [prod] = await tx
          .select()
          .from(products)
          .where(and(eq(products.storeId, storeId), eq(products.sku, spec.sku)))
          .limit(1);

        if (!prod) {
          [prod] = await tx
            .insert(products)
            .values({
              storeId,
              categoryId: biscuitCat!.id,
              sku: spec.sku,
              name: spec.name,
              brand: spec.brand,
              unit: 'packet',
              packSize: spec.packSize,
              pricePaise: spec.pricePaise,
              gstRateBps: spec.gstRateBps,
            })
            .returning();

          await tx.insert(inventory).values({
            storeId,
            productId: prod!.id,
            quantityOnHand: spec.stockQty,
            reorderLevel: spec.reorderLevel,
            reorderQuantity: 24,
          });
        } else {
          await tx
            .update(inventory)
            .set({
              quantityOnHand: spec.stockQty,
              reorderLevel: spec.reorderLevel,
              updatedAt: new Date(),
            })
            .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, prod.id)));
        }

        for (const alias of spec.aliases) {
          await tx
            .insert(productAliases)
            .values({
              storeId,
              productId: prod!.id,
              alias: alias.toLowerCase(),
              language: 'hinglish',
            })
            .onConflictDoNothing();
        }

        if (spec.stockQty <= spec.reorderLevel) {
          const [existingAlert] = await tx
            .select()
            .from(lowStockAlerts)
            .where(
              and(
                eq(lowStockAlerts.storeId, storeId),
                eq(lowStockAlerts.productId, prod!.id),
                eq(lowStockAlerts.status, 'open'),
              ),
            )
            .limit(1);
          if (!existingAlert) {
            await tx.insert(lowStockAlerts).values({
              storeId,
              productId: prod!.id,
              currentQty: spec.stockQty,
              reorderLevel: spec.reorderLevel,
              status: 'open',
            });
          } else {
            await tx
              .update(lowStockAlerts)
              .set({ currentQty: spec.stockQty, updatedAt: new Date() })
              .where(eq(lowStockAlerts.id, existingAlert.id));
          }
        } else {
          await tx
            .update(lowStockAlerts)
            .set({ status: 'resolved', resolvedAt: new Date(), updatedAt: new Date() })
            .where(
              and(
                eq(lowStockAlerts.storeId, storeId),
                eq(lowStockAlerts.productId, prod!.id),
                eq(lowStockAlerts.status, 'open'),
              ),
            );
        }

        return prod!;
      };

      // 1. Ensure Hide & Seek (stock 0) and Bourbon (stock 25)
      const hideAndSeek = await ensureDemoProduct({
        sku: 'DM-BISC-005',
        name: 'Parle Hide & Seek Chocolate Chip Biscuit',
        brand: 'Parle',
        packSize: '100g',
        pricePaise: 3000,
        gstRateBps: 1800,
        stockQty: 0,
        reorderLevel: 5,
        aliases: ['hide & seek', 'hide and seek', 'chocolate biscuit', 'biscuit'],
      });

      const bourbon = await ensureDemoProduct({
        sku: 'DM-BISC-006',
        name: 'Britannia Bourbon Chocolate Biscuit',
        brand: 'Britannia',
        packSize: '120g',
        pricePaise: 2000,
        gstRateBps: 1800,
        stockQty: 28,
        reorderLevel: 5,
        aliases: ['bourbon', 'bourbon biscuit', 'chocolate biscuit'],
      });

      // Reset Maggi & Amul Milk stock to clean demo levels
      await tx
        .update(inventory)
        .set({ quantityOnHand: 48, updatedAt: new Date() })
        .where(
          and(
            eq(inventory.storeId, storeId),
            eq(
              inventory.productId,
              tx
                .select({ id: products.id })
                .from(products)
                .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-NOOD-001')))
                .limit(1),
            ),
          ),
        );

      await tx
        .update(inventory)
        .set({ quantityOnHand: 32, updatedAt: new Date() })
        .where(
          and(
            eq(inventory.storeId, storeId),
            eq(
              inventory.productId,
              tx
                .select({ id: products.id })
                .from(products)
                .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-DAIRY-001')))
                .limit(1),
            ),
          ),
        );

      // 2. Link Bourbon as priority-1 substitute for Hide & Seek
      await tx
        .insert(productSubstitutions)
        .values({
          storeId,
          productId: hideAndSeek.id,
          substituteProductId: bourbon.id,
          priority: 1,
          reason: 'Popular chocolate cream biscuit alternative in stock at ₹20',
        })
        .onConflictDoNothing();

      // 3. Ensure Aarav demo customer exists with Hide & Seek purchase history
      let [aarav] = await tx
        .select()
        .from(customers)
        .where(and(eq(customers.storeId, storeId), eq(customers.phone, '+919899001122')))
        .limit(1);

      if (!aarav) {
        [aarav] = await tx
          .insert(customers)
          .values({
            storeId,
            name: 'Aarav Mehta',
            phone: '+919899001122',
            nickname: 'Aarav',
            preferredLanguage: 'hinglish',
            notes: 'Hackathon demo regular who loves Hide & Seek biscuits and Maggi',
            totalOrders: 4,
            totalSpentPaise: 52000,
            lastOrderAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
          })
          .returning();
      }

      await tx
        .insert(customerPreferences)
        .values({
          storeId,
          customerId: aarav!.id,
          preferenceType: 'usual_item',
          key: 'biscuit',
          value: `${hideAndSeek.name}${hideAndSeek.packSize ? ` (${hideAndSeek.packSize})` : ''}`,
          productId: hideAndSeek.id,
          confidence: 0.99,
          lastReferencedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        })
        .onConflictDoUpdate({
          target: [
            customerPreferences.storeId,
            customerPreferences.customerId,
            customerPreferences.preferenceType,
            customerPreferences.key,
          ],
          set: {
            value: `${hideAndSeek.name}${hideAndSeek.packSize ? ` (${hideAndSeek.packSize})` : ''}`,
            productId: hideAndSeek.id,
            updatedAt: new Date(),
          },
        });

      // Ensure Aarav's biscuit purchase history deterministically points to Hide & Seek
      await tx
        .delete(customerPurchaseHistory)
        .where(
          and(
            eq(customerPurchaseHistory.storeId, storeId),
            eq(customerPurchaseHistory.customerId, aarav!.id),
            sql`${customerPurchaseHistory.productId} <> ${hideAndSeek.id}`,
          ),
        );

      await tx
        .insert(customerPurchaseHistory)
        .values({
          storeId,
          customerId: aarav!.id,
          productId: hideAndSeek.id,
          purchaseCount: 4,
          lastQuantity: 1,
          lastUnitPricePaise: 3000,
          lastPurchasedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        })
        .onConflictDoUpdate({
          target: [
            customerPurchaseHistory.storeId,
            customerPurchaseHistory.customerId,
            customerPurchaseHistory.productId,
          ],
          set: {
            purchaseCount: 4,
            lastQuantity: 1,
            lastUnitPricePaise: 3000,
            lastPurchasedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
            updatedAt: new Date(),
          },
        });

      // Create a fresh conversation for Aarav
      const [conv] = await tx
        .insert(conversations)
        .values({
          storeId,
          customerId: aarav!.id,
          channel: 'whatsapp_sim',
          personalityMode: 'charming',
          status: 'active',
        })
        .returning();

      await tx.insert(inventoryMovements).values({
        storeId,
        productId: bourbon.id,
        deltaQuantity: 0,
        balanceAfter: 25,
        reason: 'demo_reset',
        referenceType: 'demo',
      });

      // Ensure realistic demo batch expiry distribution (4 near-expiry products, rest future/no-expiry)
      await ensureDemoBatchDistribution(tx, storeId, { resetDemoSubset: true });

      await tx.insert(auditLogs).values({
        storeId,
        actorType: 'system',
        actorId: request.sessionUser!.userId,
        action: 'JUDGE_DEMO_RESET',
        entityType: 'store',
        entityId: storeId,
        metadataJson: {
          customerName: aarav!.name,
          unavailableProduct: hideAndSeek.name,
          substituteProduct: bourbon.name,
        },
      });

      return {
        customer: aarav!,
        conversationId: conv!.id,
        unavailableProduct: { id: hideAndSeek.id, name: hideAndSeek.name, stock: 0 },
        substituteProduct: { id: bourbon.id, name: bourbon.name, stock: 25, pricePaise: 2000 },
      };
    });

    app.socketService.emitToStore(storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
      storeId,
      reason: 'judge_demo_reset',
    });

    return { ok: true, ...result };
  });

  app.post('/demo/reset-customer', { preHandler: [requireAuth] }, async (request) => {
    if (app.env.NODE_ENV === 'production' || !app.env.ENABLE_DEMO_AUTH) {
      throw new ForbiddenError('Customer reset is disabled in production');
    }

    const storeId = request.sessionUser!.storeId;
    const body = (request.body ?? {}) as { customerId?: string };

    const result = await app.dbConn.db.transaction(async (tx) => {
      let [demoCustomer] = body.customerId
        ? await tx
            .select()
            .from(customers)
            .where(and(eq(customers.storeId, storeId), eq(customers.id, body.customerId)))
            .limit(1)
        : await tx
            .select()
            .from(customers)
            .where(and(eq(customers.storeId, storeId), eq(customers.phone, '+919899001122')))
            .limit(1);

      if (!demoCustomer) {
        [demoCustomer] = await tx
          .insert(customers)
          .values({
            storeId,
            name: 'Aarav Mehta',
            phone: '+919899001122',
            nickname: 'Aarav',
            preferredLanguage: 'english',
            notes: 'Active single-customer demo profile',
            totalOrders: 0,
            totalSpentPaise: 0,
          })
          .returning();
      }

      const cid = demoCustomer!.id;

      // 1. Delete customer preferences & purchase history
      await tx
        .delete(customerPreferences)
        .where(and(eq(customerPreferences.storeId, storeId), eq(customerPreferences.customerId, cid)));
      await tx
        .delete(customerPurchaseHistory)
        .where(
          and(
            eq(customerPurchaseHistory.storeId, storeId),
            eq(customerPurchaseHistory.customerId, cid),
          ),
        );

      // 2. Delete draft / awaiting-confirmation orders for this customer (safe to remove)
      const convRows = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.storeId, storeId), eq(conversations.customerId, cid)));

      for (const c of convRows) {
        await tx.delete(messages).where(eq(messages.conversationId, c.id));
      }

      // Detach completed financial records so store revenue & invoices stay 100% intact
      await tx
        .update(bills)
        .set({ customerId: null })
        .where(and(eq(bills.storeId, storeId), eq(bills.customerId, cid)));

      await tx
        .update(orders)
        .set({ customerId: null, conversationId: null })
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.customerId, cid),
            eq(orders.status, 'confirmed'),
          ),
        );

      await tx
        .delete(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.customerId, cid)));

      await tx
        .delete(conversations)
        .where(and(eq(conversations.storeId, storeId), eq(conversations.customerId, cid)));

      // 3. Reset customer counters cleanly
      const [resetCustomer] = await tx
        .update(customers)
        .set({
          totalOrders: 0,
          totalSpentPaise: 0,
          lastOrderAt: null,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, cid))
        .returning();

      // 4. Create one clean fresh conversation
      const [freshConv] = await tx
        .insert(conversations)
        .values({
          storeId,
          customerId: cid,
          channel: 'whatsapp_sim',
          personalityMode: 'charming',
          detectedLanguage: 'english',
          status: 'active',
        })
        .returning();

      // Ensure realistic demo batch expiry distribution (4 near-expiry products, rest future/no-expiry)
      await ensureDemoBatchDistribution(tx, storeId, { resetDemoSubset: true });

      await tx.insert(auditLogs).values({
        storeId,
        actorType: 'owner',
        actorId: request.sessionUser!.userId,
        action: 'DEMO_CUSTOMER_RESET',
        entityType: 'customer',
        entityId: cid,
        metadataJson: { preservedStoreFinancialsAndInventory: true },
      });

      return {
        customer: resetCustomer!,
        conversationId: freshConv!.id,
      };
    });

    app.socketService.emitToStore(storeId, SOCKET_EVENTS.CUSTOMER_RESET, {
      storeId,
      customerId: result.customer.id,
      conversationId: result.conversationId,
    });
    app.socketService.emitToStore(storeId, SOCKET_EVENTS.CUSTOMER_INSIGHTS_UPDATED, {
      storeId,
      customerId: result.customer.id,
    });

    return { ok: true, ...result };
  });
}
