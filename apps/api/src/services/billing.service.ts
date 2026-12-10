import { createHash, randomUUID } from 'node:crypto';
import {
  and,
  eq,
  inArray,
  sql,
  stores,
  products,
  productCategories,
  inventory,
  inventoryMovements,
  lowStockAlerts,
  customers,
  customerPreferences,
  customerPurchaseHistory,
  orders,
  orderItems,
  bills,
  billItems,
  auditLogs,
  outboxEvents,
  idempotencyKeys,
  type Database,
} from '@dukaanmitra/database';
import {
  calculateLineTotals,
  calculateOrderSummary,
  SOCKET_EVENTS,
  type UserRole,
} from '@dukaanmitra/shared';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import type { SocketService } from '../realtime/socket.js';
import { BatchService, type BatchAllocation } from './batch.service.js';
import { PromotionService } from './promotion.service.js';

export interface BillLineInput {
  productId: string;
  quantity: number;
  wasSubstitutedFromId?: string;
}

export class BillingService {
  private readonly batchService: BatchService;
  private readonly promotionService: PromotionService;
  private onLowStockHook?: (params: {
    storeId: string;
    productIds: string[];
    conversationId?: string;
  }) => Promise<unknown[]>;

  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
    batchService?: BatchService,
    promotionService?: PromotionService,
  ) {
    this.batchService = batchService ?? new BatchService(db);
    this.promotionService = promotionService ?? new PromotionService(db);
  }

  setOnLowStockHook(
    hook: (params: {
      storeId: string;
      productIds: string[];
      conversationId?: string;
    }) => Promise<unknown[]>,
  ) {
    this.onLowStockHook = hook;
  }

  async calculateBillPreview(params: {
    storeId: string;
    items: BillLineInput[];
    discountPaise?: number;
  }) {
    if (params.items.length === 0) {
      throw new ValidationError('At least one item is required to calculate a bill');
    }

    const [store] = await this.db
      .select()
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    if (!store) throw new NotFoundError('Store not found');

    const productIds = params.items.map((i) => i.productId);
    const dbProducts = await this.db
      .select({
        id: products.id,
        name: products.name,
        unit: products.unit,
        packSize: products.packSize,
        pricePaise: products.pricePaise,
        gstRateBps: products.gstRateBps,
        quantityOnHand: inventory.quantityOnHand,
      })
      .from(products)
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(and(eq(products.storeId, params.storeId), inArray(products.id, productIds)));

    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
    const promoEval = await this.promotionService.evaluateCartPromotions({
      storeId: params.storeId,
      items: params.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    });
    const promoLineMap = new Map(promoEval.lines.map((l) => [l.productId, l]));

    const lineDetails = params.items.map((item) => {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new ValidationError(`Quantity for product ${item.productId} must be a positive integer`);
      }
      const prod = prodMap.get(item.productId);
      if (!prod) {
        throw new NotFoundError(`Product ${item.productId} not found in store`);
      }
      const pLine = promoLineMap.get(prod.id);
      if (pLine) {
        return {
          productId: prod.id,
          productName: prod.name,
          unit: prod.unit,
          packSize: prod.packSize,
          quantity: item.quantity,
          unitPricePaise: pLine.finalUnitPricePaise,
          originalUnitPricePaise: pLine.originalUnitPricePaise,
          promoDiscountPaise: pLine.totalPromoDiscountPaise,
          finalUnitPricePaise: pLine.finalUnitPricePaise,
          promotionType: pLine.promotionType,
          gstRateBps: prod.gstRateBps,
          availableQty: prod.quantityOnHand,
          wasSubstitutedFromId: item.wasSubstitutedFromId ?? null,
          subtotalPaise: pLine.effectiveSubtotalPaise,
          taxPaise: pLine.taxPaise,
          lineTotalPaise: pLine.lineTotalPaise,
        };
      }
      const calc = calculateLineTotals({
        unitPricePaise: prod.pricePaise,
        quantity: item.quantity,
        gstRateBps: prod.gstRateBps,
      });

      return {
        productId: prod.id,
        productName: prod.name,
        unit: prod.unit,
        packSize: prod.packSize,
        quantity: item.quantity,
        unitPricePaise: prod.pricePaise,
        originalUnitPricePaise: prod.pricePaise,
        promoDiscountPaise: 0,
        finalUnitPricePaise: prod.pricePaise,
        promotionType: null,
        gstRateBps: prod.gstRateBps,
        availableQty: prod.quantityOnHand,
        wasSubstitutedFromId: item.wasSubstitutedFromId ?? null,
        ...calc,
      };
    });

    const summary = calculateOrderSummary(lineDetails, params.discountPaise ?? 0);
    return {
      ...summary,
      promoSavingsPaise: promoEval.totalPromoSavingsPaise,
      promotions: {
        qualifyingSubtotalPaise: promoEval.qualifyingSubtotalPaise,
        nearExpiryMinCartPaise: promoEval.nearExpiryMinCartPaise,
        nearExpiryUnlocked: promoEval.nearExpiryUnlocked,
        amountToUnlockPaise: promoEval.amountToUnlockPaise,
      },
      items: lineDetails,
    };
  }

  async createDraftOrder(params: {
    storeId: string;
    customerId?: string;
    conversationId?: string;
    items: BillLineInput[];
    discountPaise?: number;
    idempotencyKey?: string;
  }) {
    const preview = await this.calculateBillPreview({
      storeId: params.storeId,
      items: params.items,
      discountPaise: params.discountPaise,
    });

    const idemKey = params.idempotencyKey ?? `draft-${randomUUID()}`;
    const orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

    const created = await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.storeId, params.storeId), eq(orders.idempotencyKey, idemKey)))
        .limit(1);

      if (existing) {
        return existing;
      }

      const [order] = await tx
        .insert(orders)
        .values({
          storeId: params.storeId,
          customerId: params.customerId ?? null,
          conversationId: params.conversationId ?? null,
          orderNumber,
          status: 'draft',
          subtotalPaise: preview.subtotalPaise,
          taxPaise: preview.taxPaise,
          discountPaise: preview.discountPaise,
          totalPaise: preview.totalPaise,
          idempotencyKey: idemKey,
        })
        .returning();

      await tx.insert(orderItems).values(
        preview.items.map((item) => ({
          storeId: params.storeId,
          orderId: order!.id,
          productId: item.productId,
          productNameSnapshot: item.productName,
          unitSnapshot: item.unit,
          quantity: item.quantity,
          unitPricePaise: item.unitPricePaise,
          gstRateBps: item.gstRateBps,
          taxPaise: item.taxPaise,
          lineTotalPaise: item.lineTotalPaise,
          wasSubstitutedFromId: item.wasSubstitutedFromId,
        })),
      );

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'mcp_tool',
        actorId: 'billing-mcp',
        action: 'DRAFT_ORDER_CREATED',
        entityType: 'order',
        entityId: order!.id,
        idempotencyKey: idemKey,
        metadataJson: { totalPaise: preview.totalPaise, itemCount: preview.items.length },
      });

      return order!;
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.ORDER_CREATED, {
      storeId: params.storeId,
      orderId: created.id,
      orderNumber: created.orderNumber,
      status: created.status,
      totalPaise: created.totalPaise,
    });
    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
      storeId: params.storeId,
      reason: 'order_created',
    });

    return {
      orderId: created.id,
      orderNumber: created.orderNumber,
      status: created.status,
      subtotalPaise: created.subtotalPaise,
      taxPaise: created.taxPaise,
      discountPaise: created.discountPaise,
      totalPaise: created.totalPaise,
      items: preview.items,
    };
  }

  async finalizeCheckout(params: {
    storeId: string;
    orderId?: string;
    customerId?: string;
    conversationId?: string;
    items?: BillLineInput[];
    discountPaise?: number;
    paymentMethod?: 'cash' | 'upi' | 'udhaar';
    customerConfirmed: boolean;
    idempotencyKey: string;
    expectedTotalPaise?: number;
    actorId?: string;
  }) {
    if (!params.customerConfirmed) {
      throw new ValidationError('Explicit customer confirmation is required before finalizing checkout');
    }
    if (!params.idempotencyKey.trim()) {
      throw new ValidationError('idempotencyKey is required for checkout');
    }

    const reqHash = createHash('sha256')
      .update(
        JSON.stringify({
          orderId: params.orderId ?? null,
          customerId: params.customerId ?? null,
          items: params.items ?? null,
          discountPaise: params.discountPaise ?? 0,
        }),
      )
      .digest('hex');

    const txResult = await this.db.transaction(async (tx) => {
      // 1. Idempotency check
      const [existingIdem] = await tx
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.storeId, params.storeId),
            eq(idempotencyKeys.key, params.idempotencyKey),
            eq(idempotencyKeys.operation, 'finalize_checkout'),
          ),
        )
        .limit(1);

      if (existingIdem) {
        if (existingIdem.status === 'completed' && existingIdem.responseJson) {
          return {
            replay: true as const,
            result: existingIdem.responseJson as {
              orderId: string;
              orderNumber: string;
              billId: string;
              billNumber: string;
              totalPaise: number;
              status: string;
              paymentStatus: string;
            },
            inventoryEvents: [] as Array<{
              productId: string;
              name: string;
              stockQty: number;
              reorderLevel: number;
              crossedLowStock: boolean;
            }>,
          };
        }
        throw new ConflictError('Checkout already in progress for this idempotencyKey');
      }

      await tx.insert(idempotencyKeys).values({
        storeId: params.storeId,
        key: params.idempotencyKey,
        operation: 'finalize_checkout',
        requestHash: reqHash,
        status: 'in_progress',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });

      // 2. Resolve items & customerId (either from draft order or direct items)
      let targetOrderId = params.orderId;
      let resolvedCustomerId = params.customerId ?? null;
      let resolvedItems: BillLineInput[] = params.items ?? [];

      if (targetOrderId) {
        const [existingOrder] = await tx
          .select()
          .from(orders)
          .where(and(eq(orders.storeId, params.storeId), eq(orders.id, targetOrderId)))
          .for('update');

        if (!existingOrder) throw new NotFoundError('Draft order not found');

        // Idempotent replay by orderId if already confirmed/completed with a finalized bill
        if (
          existingOrder.status === 'confirmed' ||
          existingOrder.status === 'CONFIRMED' ||
          existingOrder.status === 'COMPLETED'
        ) {
          const [existingBill] = await tx
            .select()
            .from(bills)
            .where(and(eq(bills.storeId, params.storeId), eq(bills.orderId, existingOrder.id)))
            .limit(1);

          if (existingBill) {
            const replayPayload = {
              orderId: existingOrder.id,
              orderNumber: existingOrder.orderNumber,
              billId: existingBill.id,
              billNumber: existingBill.billNumber,
              subtotalPaise: existingBill.subtotalPaise,
              taxPaise: existingBill.taxPaise,
              discountPaise: existingBill.discountPaise,
              totalPaise: existingBill.totalPaise,
              status: existingOrder.status,
              paymentStatus: existingBill.paymentStatus,
            };
            await tx
              .update(idempotencyKeys)
              .set({ status: 'completed', responseJson: replayPayload })
              .where(
                and(
                  eq(idempotencyKeys.storeId, params.storeId),
                  eq(idempotencyKeys.key, params.idempotencyKey),
                  eq(idempotencyKeys.operation, 'finalize_checkout'),
                ),
              );
            return {
              replay: true as const,
              result: replayPayload,
              inventoryEvents: [] as Array<{
                productId: string;
                name: string;
                stockQty: number;
                reorderLevel: number;
                crossedLowStock: boolean;
              }>,
            };
          }
          throw new ConflictError(`Order ${existingOrder.orderNumber} is already ${existingOrder.status}`);
        }
        if (existingOrder.status === 'cancelled' || existingOrder.status === 'CANCELLED') {
          throw new ConflictError(`Order ${existingOrder.orderNumber} is cancelled`);
        }

        resolvedCustomerId = resolvedCustomerId ?? existingOrder.customerId;
        if (resolvedItems.length === 0) {
          const existingOrderItems = await tx
            .select()
            .from(orderItems)
            .where(eq(orderItems.orderId, targetOrderId));
          resolvedItems = existingOrderItems.map((oi) => ({
            productId: oi.productId,
            quantity: oi.quantity,
            wasSubstitutedFromId: oi.wasSubstitutedFromId ?? undefined,
          }));
        }
      } else if (params.conversationId && resolvedItems.length === 0) {
        // Resolve active draft cart for conversationId if caller didn't pass orderId/items
        const [activeDraft] = await tx
          .select()
          .from(orders)
          .where(
            and(
              eq(orders.storeId, params.storeId),
              eq(orders.conversationId, params.conversationId),
              inArray(orders.status, ['draft', 'DRAFT', 'AWAITING_CONFIRMATION']),
            ),
          )
          .limit(1)
          .for('update');

        if (activeDraft) {
          targetOrderId = activeDraft.id;
          resolvedCustomerId = resolvedCustomerId ?? activeDraft.customerId;
          const draftItems = await tx
            .select()
            .from(orderItems)
            .where(eq(orderItems.orderId, activeDraft.id));
          resolvedItems = draftItems.map((oi) => ({
            productId: oi.productId,
            quantity: oi.quantity,
            wasSubstitutedFromId: oi.wasSubstitutedFromId ?? undefined,
          }));
        }
      }

      if (resolvedItems.length === 0) {
        throw new ValidationError('No items provided for checkout');
      }

      if (resolvedCustomerId) {
        const [cust] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.storeId, params.storeId), eq(customers.id, resolvedCustomerId)))
          .limit(1);
        if (!cust) throw new NotFoundError('Customer not found in this store');
      }

      // 3. Sort product IDs deterministically and lock inventory rows FOR UPDATE
      const sortedItems = [...resolvedItems].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      );
      const productIds = sortedItems.map((i) => i.productId);

      const lockedRows = await tx
        .select({
          invId: inventory.id,
          productId: products.id,
          name: products.name,
          unit: products.unit,
          pricePaise: products.pricePaise,
          gstRateBps: products.gstRateBps,
          quantityOnHand: inventory.quantityOnHand,
          reorderLevel: inventory.reorderLevel,
        })
        .from(inventory)
        .innerJoin(products, eq(inventory.productId, products.id))
        .where(and(eq(inventory.storeId, params.storeId), inArray(inventory.productId, productIds)))
        .orderBy(inventory.productId)
        .for('update');

      const rowMap = new Map(lockedRows.map((r) => [r.productId, r]));

      // Evaluate authoritative backend promotions at checkout time
      const promoEval = await this.promotionService.evaluateCartPromotions({
        storeId: params.storeId,
        items: sortedItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      });
      const promoLineMap = new Map(promoEval.lines.map((l) => [l.productId, l]));

      const calculatedLines = sortedItems.map((item) => {
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
          throw new ValidationError('Item quantity must be a positive integer');
        }
        const row = rowMap.get(item.productId);
        if (!row) {
          throw new NotFoundError(`Product ${item.productId} not found in store inventory`);
        }
        if (row.quantityOnHand < item.quantity) {
          throw new ConflictError(
            `Insufficient stock for ${row.name}: requested ${item.quantity}, available ${row.quantityOnHand}`,
          );
        }
        const pLine = promoLineMap.get(row.productId);
        if (pLine) {
          return {
            ...row,
            quantity: item.quantity,
            wasSubstitutedFromId: item.wasSubstitutedFromId ?? null,
            originalUnitPricePaise: pLine.originalUnitPricePaise,
            promoDiscountPaise: pLine.totalPromoDiscountPaise,
            finalUnitPricePaise: pLine.finalUnitPricePaise,
            promotionId: pLine.promotionId,
            promotionType: pLine.promotionType,
            subtotalPaise: pLine.effectiveSubtotalPaise,
            taxPaise: pLine.taxPaise,
            lineTotalPaise: pLine.lineTotalPaise,
            batchAllocations: [] as BatchAllocation[],
          };
        }
        const calc = calculateLineTotals({
          unitPricePaise: row.pricePaise,
          quantity: item.quantity,
          gstRateBps: row.gstRateBps,
        });
        return {
          ...row,
          quantity: item.quantity,
          wasSubstitutedFromId: item.wasSubstitutedFromId ?? null,
          originalUnitPricePaise: row.pricePaise,
          promoDiscountPaise: 0,
          finalUnitPricePaise: row.pricePaise,
          promotionId: null as string | null,
          promotionType: null as string | null,
          ...calc,
          batchAllocations: [] as BatchAllocation[],
        };
      });

      const summary = calculateOrderSummary(calculatedLines, params.discountPaise ?? 0);
      const promoSavingsPaise = promoEval.totalPromoSavingsPaise;

      if (
        params.expectedTotalPaise !== undefined &&
        params.expectedTotalPaise !== summary.totalPaise
      ) {
        throw new ConflictError(
          `Cart total changed from ${(params.expectedTotalPaise / 100).toFixed(2)} to ${(summary.totalPaise / 100).toFixed(2)} because promotion eligibility or prices changed. Please review your cart.`,
        );
      }

      // 4. Create or update Order
      const now = new Date();
      let orderNumber: string;

      if (targetOrderId) {
        const [updatedOrder] = await tx
          .update(orders)
          .set({
            customerId: resolvedCustomerId,
            status: 'confirmed',
            subtotalPaise: summary.subtotalPaise,
            taxPaise: summary.taxPaise,
            discountPaise: summary.discountPaise,
            promoSavingsPaise,
            totalPaise: summary.totalPaise,
            confirmedAt: now,
            updatedAt: now,
          })
          .where(eq(orders.id, targetOrderId))
          .returning();
        orderNumber = updatedOrder!.orderNumber;

        await tx.delete(orderItems).where(eq(orderItems.orderId, targetOrderId));
      } else {
        orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
        const [newOrder] = await tx
          .insert(orders)
          .values({
            storeId: params.storeId,
            customerId: resolvedCustomerId,
            conversationId: params.conversationId ?? null,
            orderNumber,
            status: 'confirmed',
            subtotalPaise: summary.subtotalPaise,
            taxPaise: summary.taxPaise,
            discountPaise: summary.discountPaise,
            promoSavingsPaise,
            totalPaise: summary.totalPaise,
            idempotencyKey: params.idempotencyKey,
            confirmedAt: now,
          })
          .returning();
        targetOrderId = newOrder!.id;
      }

      await tx.insert(orderItems).values(
        calculatedLines.map((line) => ({
          storeId: params.storeId,
          orderId: targetOrderId!,
          productId: line.productId,
          productNameSnapshot: line.name,
          unitSnapshot: line.unit,
          quantity: line.quantity,
          unitPricePaise: line.finalUnitPricePaise,
          originalUnitPricePaise: line.originalUnitPricePaise,
          promoDiscountPaise: line.promoDiscountPaise,
          finalUnitPricePaise: line.finalUnitPricePaise,
          promotionId: line.promotionId,
          promotionType: line.promotionType,
          batchAllocationsJson: line.batchAllocations,
          gstRateBps: line.gstRateBps,
          taxPaise: line.taxPaise,
          lineTotalPaise: line.lineTotalPaise,
          wasSubstitutedFromId: line.wasSubstitutedFromId,
        })),
      );

      // 5. Deduct inventory & write movements + low-stock alerts
      const inventoryEvents: Array<{
        productId: string;
        name: string;
        stockQty: number;
        reorderLevel: number;
        crossedLowStock: boolean;
      }> = [];

      for (const line of calculatedLines) {
        // FEFO batch allocation (excludes expired batches, locks FOR UPDATE, syncs inventory)
        const fefo = await this.batchService.allocateBatchesFEFO(tx, {
          storeId: params.storeId,
          productId: line.productId,
          quantity: line.quantity,
        });
        line.batchAllocations = fefo.allocations;

        let newQty: number;
        if (fefo.remainingSellable >= 0) {
          newQty = fefo.remainingSellable;
        } else {
          newQty = line.quantityOnHand - line.quantity;
          await tx
            .update(inventory)
            .set({ quantityOnHand: newQty, updatedAt: now })
            .where(eq(inventory.id, line.invId));
        }

        await tx.insert(inventoryMovements).values({
          storeId: params.storeId,
          productId: line.productId,
          deltaQuantity: -line.quantity,
          balanceAfter: newQty,
          reason: 'order_confirmed',
          referenceType: 'order',
          referenceId: targetOrderId!,
        });

        const crossedLowStock = newQty <= line.reorderLevel;
        if (crossedLowStock) {
          const [existingAlert] = await tx
            .select()
            .from(lowStockAlerts)
            .where(
              and(
                eq(lowStockAlerts.storeId, params.storeId),
                eq(lowStockAlerts.productId, line.productId),
                eq(lowStockAlerts.status, 'open'),
              ),
            )
            .limit(1);

          if (!existingAlert) {
            await tx.insert(lowStockAlerts).values({
              storeId: params.storeId,
              productId: line.productId,
              currentQty: newQty,
              reorderLevel: line.reorderLevel,
              status: 'open',
            });
          } else {
            await tx
              .update(lowStockAlerts)
              .set({ currentQty: newQty, updatedAt: now })
              .where(eq(lowStockAlerts.id, existingAlert.id));
          }
        }

        inventoryEvents.push({
          productId: line.productId,
          name: line.name,
          stockQty: newQty,
          reorderLevel: line.reorderLevel,
          crossedLowStock,
        });
      }

      // 6. Create Bill & Bill Items
      const billNumber = `BILL-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
      const paymentMethod = params.paymentMethod ?? null;
      const paymentStatus =
        paymentMethod === 'udhaar' ? 'udhaar' : paymentMethod ? 'paid' : 'unpaid';

      const [bill] = await tx
        .insert(bills)
        .values({
          storeId: params.storeId,
          orderId: targetOrderId!,
          customerId: resolvedCustomerId,
          billNumber,
          subtotalPaise: summary.subtotalPaise,
          taxPaise: summary.taxPaise,
          discountPaise: summary.discountPaise,
          promoSavingsPaise,
          totalPaise: summary.totalPaise,
          paymentStatus,
          paymentMethod,
          issuedAt: now,
        })
        .returning();

      await tx.insert(billItems).values(
        calculatedLines.map((line) => ({
          storeId: params.storeId,
          billId: bill!.id,
          productId: line.productId,
          productName: line.name,
          unit: line.unit,
          quantity: line.quantity,
          unitPricePaise: line.finalUnitPricePaise,
          originalUnitPricePaise: line.originalUnitPricePaise,
          promoDiscountPaise: line.promoDiscountPaise,
          finalUnitPricePaise: line.finalUnitPricePaise,
          promotionType: line.promotionType,
          batchAllocationsJson: line.batchAllocations,
          gstRateBps: line.gstRateBps,
          taxPaise: line.taxPaise,
          lineTotalPaise: line.lineTotalPaise,
        })),
      );

      if (promoSavingsPaise > 0) {
        await tx.insert(auditLogs).values({
          storeId: params.storeId,
          actorType: 'customer',
          actorId: resolvedCustomerId ?? params.actorId ?? 'customer',
          action: 'PROMOTION_PURCHASED',
          entityType: 'order',
          entityId: targetOrderId!,
          metadataJson: {
            orderNumber,
            promoSavingsPaise,
            discountedItems: calculatedLines
              .filter((l) => l.promoDiscountPaise > 0)
              .map((l) => ({
                productId: l.productId,
                productName: l.name,
                promotionType: l.promotionType,
                promoDiscountPaise: l.promoDiscountPaise,
              })),
          },
        });
      }

      // 7. Update Customer stats & Purchase History
      if (resolvedCustomerId) {
        await tx
          .update(customers)
          .set({
            totalOrders: sql`${customers.totalOrders} + 1`,
            totalSpentPaise: sql`${customers.totalSpentPaise} + ${summary.totalPaise}`,
            lastOrderAt: now,
            updatedAt: now,
          })
          .where(eq(customers.id, resolvedCustomerId));

        for (const line of calculatedLines) {
          await tx
            .insert(customerPurchaseHistory)
            .values({
              storeId: params.storeId,
              customerId: resolvedCustomerId,
              productId: line.productId,
              purchaseCount: 1,
              lastQuantity: line.quantity,
              lastUnitPricePaise: line.pricePaise,
              lastPurchasedAt: now,
            })
            .onConflictDoUpdate({
              target: [
                customerPurchaseHistory.storeId,
                customerPurchaseHistory.customerId,
                customerPurchaseHistory.productId,
              ],
              set: {
                purchaseCount: sql`${customerPurchaseHistory.purchaseCount} + 1`,
                lastQuantity: line.quantity,
                lastUnitPricePaise: line.pricePaise,
                lastPurchasedAt: now,
                updatedAt: now,
              },
            });

          // Sync dynamic customer_preferences with authoritative catalogue product & packSize
          const [prodMeta] = await tx
            .select({
              name: products.name,
              packSize: products.packSize,
              categoryName: productCategories.name,
            })
            .from(products)
            .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
            .where(eq(products.id, line.productId))
            .limit(1);

          if (prodMeta) {
            const label = `${prodMeta.name}${prodMeta.packSize ? ` (${prodMeta.packSize})` : ''}`;
            const lowerName = prodMeta.name.toLowerCase();
            const lowerCat = prodMeta.categoryName.toLowerCase();
            const prefKey = lowerName.includes('biscuit') || lowerCat.includes('biscuit')
              ? 'biscuit'
              : lowerName.includes('milk') || lowerCat.includes('dairy')
                ? 'milk'
                : lowerCat.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'recent_item';

            await tx
              .insert(customerPreferences)
              .values({
                storeId: params.storeId,
                customerId: resolvedCustomerId,
                preferenceType: 'usual_item',
                key: prefKey,
                value: label,
                productId: line.productId,
                confidence: 0.95,
                lastReferencedAt: now,
              })
              .onConflictDoUpdate({
                target: [
                  customerPreferences.storeId,
                  customerPreferences.customerId,
                  customerPreferences.preferenceType,
                  customerPreferences.key,
                ],
                set: {
                  value: label,
                  productId: line.productId,
                  lastReferencedAt: now,
                  updatedAt: now,
                },
              });
          }
        }
      }

      // 8. Audit & Outbox
      const resultPayload = {
        orderId: targetOrderId!,
        orderNumber,
        billId: bill!.id,
        billNumber: bill!.billNumber,
        subtotalPaise: summary.subtotalPaise,
        taxPaise: summary.taxPaise,
        discountPaise: summary.discountPaise,
        totalPaise: summary.totalPaise,
        status: 'confirmed',
        paymentStatus,
      };

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'mcp_tool',
        actorId: params.actorId ?? 'billing-mcp',
        action: 'CHECKOUT_FINALIZED',
        entityType: 'bill',
        entityId: bill!.id,
        idempotencyKey: params.idempotencyKey,
        metadataJson: resultPayload,
      });

      await tx.insert(outboxEvents).values({
        storeId: params.storeId,
        eventType: 'CHECKOUT_FINALIZED',
        payloadJson: resultPayload,
        status: 'published',
        publishedAt: now,
      });

      await tx
        .update(idempotencyKeys)
        .set({ status: 'completed', responseJson: resultPayload })
        .where(
          and(
            eq(idempotencyKeys.storeId, params.storeId),
            eq(idempotencyKeys.key, params.idempotencyKey),
            eq(idempotencyKeys.operation, 'finalize_checkout'),
          ),
        );

      return {
        replay: false as const,
        result: resultPayload,
        inventoryEvents,
      };
    });

    if (!txResult.replay) {
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.ORDER_UPDATED, {
        storeId: params.storeId,
        orderId: txResult.result.orderId,
        orderNumber: txResult.result.orderNumber,
        status: 'confirmed',
        totalPaise: txResult.result.totalPaise,
      });

      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.BILL_CREATED, {
        storeId: params.storeId,
        billId: txResult.result.billId,
        billNumber: txResult.result.billNumber,
        orderId: txResult.result.orderId,
        totalPaise: txResult.result.totalPaise,
        paymentStatus: txResult.result.paymentStatus,
      });

      for (const invEvt of txResult.inventoryEvents) {
        this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_UPDATED, {
          storeId: params.storeId,
          productId: invEvt.productId,
          name: invEvt.name,
          stockQty: invEvt.stockQty,
          reorderLevel: invEvt.reorderLevel,
          reason: 'order_confirmed',
        });
        this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_MOVEMENT_CREATED, {
          storeId: params.storeId,
          productId: invEvt.productId,
          name: invEvt.name,
          balanceAfter: invEvt.stockQty,
          reason: 'order_confirmed',
        });
        if (invEvt.crossedLowStock) {
          this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.INVENTORY_LOW_STOCK, {
            storeId: params.storeId,
            productId: invEvt.productId,
            name: invEvt.name,
            stockQty: invEvt.stockQty,
            reorderLevel: invEvt.reorderLevel,
          });
        }
      }

      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.ORDER_CHECKOUT_COMPLETED, {
        storeId: params.storeId,
        orderId: txResult.result.orderId,
        billId: txResult.result.billId,
        billNumber: txResult.result.billNumber,
        totalPaise: txResult.result.totalPaise,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.CUSTOMER_MEMORY_UPDATED, {
        storeId: params.storeId,
        customerId: txResult.result.orderId,
        reason: 'checkout_finalized',
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.CUSTOMER_INSIGHTS_UPDATED, {
        storeId: params.storeId,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.STORE_INSIGHTS_UPDATED, {
        storeId: params.storeId,
      });
      if (params.conversationId) {
        this.socketService.emitToConversation(params.conversationId, SOCKET_EVENTS.CART_UPDATED, {
          conversationId: params.conversationId,
          cleared: true,
        });
      }

      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
        storeId: params.storeId,
        reason: 'checkout_finalized',
      });

      const lowStockIds = txResult.inventoryEvents
        .filter((e) => e.crossedLowStock || e.stockQty < 10)
        .map((e) => e.productId);

      let triggeredReorders: unknown[] = [];
      if (lowStockIds.length > 0 && this.onLowStockHook) {
        triggeredReorders = await this.onLowStockHook({
          storeId: params.storeId,
          productIds: lowStockIds,
          conversationId: params.conversationId,
        });
      }

      return {
        ...txResult.result,
        triggeredReorders,
      };
    }

    return txResult.result;
  }

  async getBill(params: {
    storeId: string;
    billId?: string;
    billNumber?: string;
    orderId?: string;
  }) {
    if (!params.billId && !params.billNumber && !params.orderId) {
      throw new ValidationError('Provide billId, billNumber, or orderId');
    }

    const cond = params.billId
      ? and(eq(bills.storeId, params.storeId), eq(bills.id, params.billId))
      : params.billNumber
        ? and(eq(bills.storeId, params.storeId), eq(bills.billNumber, params.billNumber))
        : and(eq(bills.storeId, params.storeId), eq(bills.orderId, params.orderId!));

    const [billRow] = await this.db
      .select({
        bill: bills,
        orderNumber: orders.orderNumber,
      })
      .from(bills)
      .leftJoin(orders, eq(bills.orderId, orders.id))
      .where(cond)
      .limit(1);
    if (!billRow) throw new NotFoundError('Bill not found in this store');
    const bill = {
      ...billRow.bill,
      orderNumber: billRow.orderNumber ?? billRow.bill.orderId.slice(0, 8),
    };

    const [store] = await this.db
      .select({
        name: stores.name,
        address: stores.address,
        phone: stores.phone,
        gstin: stores.gstin,
      })
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    const [customer] = bill.customerId
      ? await this.db
          .select({ name: customers.name, phone: customers.phone })
          .from(customers)
          .where(eq(customers.id, bill.customerId))
          .limit(1)
      : [null];

    const items = await this.db
      .select({
        id: billItems.id,
        billId: billItems.billId,
        productId: billItems.productId,
        productName: billItems.productName,
        unit: billItems.unit,
        quantity: billItems.quantity,
        unitPricePaise: billItems.unitPricePaise,
        gstRateBps: billItems.gstRateBps,
        taxPaise: billItems.taxPaise,
        lineTotalPaise: billItems.lineTotalPaise,
        imageUrl: products.imageUrl,
      })
      .from(billItems)
      .leftJoin(products, eq(billItems.productId, products.id))
      .where(and(eq(billItems.storeId, params.storeId), eq(billItems.billId, bill.id)));

    return { bill, items, store: store ?? null, customer: customer ?? null };
  }

  async getOrderDetails(params: { storeId: string; orderId?: string; orderNumber?: string }) {
    if (!params.orderId && !params.orderNumber) {
      throw new ValidationError('Provide orderId or orderNumber');
    }

    const cond = params.orderId
      ? and(eq(orders.storeId, params.storeId), eq(orders.id, params.orderId))
      : and(eq(orders.storeId, params.storeId), eq(orders.orderNumber, params.orderNumber!));

    const [order] = await this.db.select().from(orders).where(cond).limit(1);
    if (!order) throw new NotFoundError('Order not found in this store');

    const items = await this.db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.storeId, params.storeId), eq(orderItems.orderId, order.id)));

    const [linkedBill] = await this.db
      .select({ id: bills.id, billNumber: bills.billNumber })
      .from(bills)
      .where(and(eq(bills.storeId, params.storeId), eq(bills.orderId, order.id)))
      .limit(1);

    return { order, items, billId: linkedBill?.id ?? null, billNumber: linkedBill?.billNumber ?? null };
  }

  async voidBill(params: {
    storeId: string;
    billId: string;
    reason: string;
    restoreStock: boolean;
    actorId: string;
    actorRole: UserRole;
  }) {
    if (!['owner', 'manager'].includes(params.actorRole)) {
      throw new ForbiddenError('Only store owner or manager can void a bill');
    }
    if (!params.reason.trim()) {
      throw new ValidationError('Void reason is required');
    }

    const result = await this.db.transaction(async (tx) => {
      const [bill] = await tx
        .select()
        .from(bills)
        .where(and(eq(bills.storeId, params.storeId), eq(bills.id, params.billId)))
        .for('update');

      if (!bill) throw new NotFoundError('Bill not found');
      if (bill.paymentStatus === 'voided') {
        throw new ConflictError('Bill is already voided');
      }

      const now = new Date();
      await tx
        .update(bills)
        .set({ paymentStatus: 'voided', updatedAt: now })
        .where(eq(bills.id, bill.id));

      await tx
        .update(orders)
        .set({ status: 'cancelled', updatedAt: now })
        .where(eq(orders.id, bill.orderId));

      if (params.restoreStock) {
        const items = await tx
          .select()
          .from(billItems)
          .where(eq(billItems.billId, bill.id));

        for (const item of items) {
          const [inv] = await tx
            .select()
            .from(inventory)
            .where(and(eq(inventory.storeId, params.storeId), eq(inventory.productId, item.productId)))
            .for('update');

          if (inv) {
            const newQty = inv.quantityOnHand + item.quantity;
            await tx
              .update(inventory)
              .set({ quantityOnHand: newQty, updatedAt: now })
              .where(eq(inventory.id, inv.id));

            await tx.insert(inventoryMovements).values({
              storeId: params.storeId,
              productId: item.productId,
              deltaQuantity: item.quantity,
              balanceAfter: newQty,
              reason: 'order_cancelled',
              referenceType: 'bill_void',
              referenceId: bill.id,
            });
          }
        }
      }

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: params.actorRole === 'owner' ? 'owner' : 'staff',
        actorId: params.actorId,
        action: 'BILL_VOIDED',
        entityType: 'bill',
        entityId: bill.id,
        metadataJson: { reason: params.reason, restoreStock: params.restoreStock },
      });

      return {
        billId: bill.id,
        billNumber: bill.billNumber,
        orderId: bill.orderId,
        status: 'voided',
        stockRestored: params.restoreStock,
      };
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.ORDER_UPDATED, {
      storeId: params.storeId,
      orderId: result.orderId,
      orderNumber: result.billNumber,
      status: 'cancelled',
      totalPaise: 0,
    });

    return result;
  }
}
