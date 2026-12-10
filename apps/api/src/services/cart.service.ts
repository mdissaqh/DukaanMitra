import { randomUUID } from 'node:crypto';
import {
  and,
  desc,
  eq,
  inArray,
  inventory,
  orderItems,
  orders,
  products,
  type Database,
} from '@dukaanmitra/database';
import {
  calculateLineTotals,
  calculateOrderSummary,
  SOCKET_EVENTS,
  type CartOperation,
} from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import type { SocketService } from '../realtime/socket.js';
import {
  PromotionService,
  type CartPromotionsEvaluation,
  type EvaluatedOfferCard,
} from './promotion.service.js';

export interface CartItemView {
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  packSize: string | null;
  imageUrl: string | null;
  imageUrls?: string[];
  quantity: number;
  unitPricePaise: number;
  originalUnitPricePaise: number;
  promoDiscountPerUnitPaise: number;
  totalPromoDiscountPaise: number;
  finalUnitPricePaise: number;
  promotionType: 'near_expiry' | 'slow_moving' | null;
  promotionName: string | null;
  gstRateBps: number;
  taxPaise: number;
  lineTotalPaise: number;
  availableQty: number;
  exceedsStock: boolean;
  wasSubstitutedFromId: string | null;
}

export interface CartView {
  orderId: string | null;
  orderNumber: string | null;
  status: string;
  items: CartItemView[];
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  promoSavingsPaise: number;
  totalPaise: number;
  promotions: {
    qualifyingSubtotalPaise: number;
    nearExpiryMinCartPaise: number;
    nearExpiryUnlocked: boolean;
    amountToUnlockPaise: number;
    nearExpiryOffers: EvaluatedOfferCard[];
    slowMovingOffers: EvaluatedOfferCard[];
  };
}

export class CartService {
  private readonly promotionService: PromotionService;

  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
    promotionService?: PromotionService,
  ) {
    this.promotionService = promotionService ?? new PromotionService(db);
  }

  async getCart(params: { storeId: string; conversationId: string }): Promise<CartView> {
    const [draft] = await this.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.storeId, params.storeId),
          eq(orders.conversationId, params.conversationId),
          inArray(orders.status, ['draft', 'DRAFT', 'AWAITING_CONFIRMATION']),
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(1);

    if (!draft) {
      const emptyEval = await this.promotionService.evaluateCartPromotions({
        storeId: params.storeId,
        items: [],
      });
      return {
        orderId: null,
        orderNumber: null,
        status: 'DRAFT',
        items: [],
        subtotalPaise: 0,
        taxPaise: 0,
        discountPaise: 0,
        promoSavingsPaise: 0,
        totalPaise: 0,
        promotions: {
          qualifyingSubtotalPaise: emptyEval.qualifyingSubtotalPaise,
          nearExpiryMinCartPaise: emptyEval.nearExpiryMinCartPaise,
          nearExpiryUnlocked: emptyEval.nearExpiryUnlocked,
          amountToUnlockPaise: emptyEval.amountToUnlockPaise,
          nearExpiryOffers: emptyEval.nearExpiryOffers,
          slowMovingOffers: emptyEval.slowMovingOffers,
        },
      };
    }

    const rows = await this.db
      .select({
        productId: orderItems.productId,
        productName: products.name,
        sku: products.sku,
        unit: products.unit,
        packSize: products.packSize,
        imageUrl: products.imageUrl,
        imageUrls: products.imageUrls,
        quantity: orderItems.quantity,
        unitPricePaise: products.pricePaise,
        gstRateBps: products.gstRateBps,
        availableQty: inventory.quantityOnHand,
        wasSubstitutedFromId: orderItems.wasSubstitutedFromId,
      })
      .from(orderItems)
      .innerJoin(products, eq(orderItems.productId, products.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(and(eq(orderItems.storeId, params.storeId), eq(orderItems.orderId, draft.id)));

    const promoEval: CartPromotionsEvaluation = await this.promotionService.evaluateCartPromotions({
      storeId: params.storeId,
      items: rows.map((r) => ({ productId: r.productId, quantity: r.quantity })),
    });
    const promoLineMap = new Map(promoEval.lines.map((l) => [l.productId, l]));

    const items: CartItemView[] = rows.map((r) => {
      const pLine = promoLineMap.get(r.productId);
      if (pLine) {
        return {
          ...r,
          unitPricePaise: pLine.finalUnitPricePaise,
          originalUnitPricePaise: pLine.originalUnitPricePaise,
          promoDiscountPerUnitPaise: pLine.promoDiscountPerUnitPaise,
          totalPromoDiscountPaise: pLine.totalPromoDiscountPaise,
          finalUnitPricePaise: pLine.finalUnitPricePaise,
          promotionType: pLine.promotionType,
          promotionName: pLine.promotionName,
          taxPaise: pLine.taxPaise,
          lineTotalPaise: pLine.lineTotalPaise,
          exceedsStock: r.quantity > r.availableQty,
        };
      }
      const calc = calculateLineTotals({
        unitPricePaise: r.unitPricePaise,
        quantity: r.quantity,
        gstRateBps: r.gstRateBps,
      });
      return {
        ...r,
        originalUnitPricePaise: r.unitPricePaise,
        promoDiscountPerUnitPaise: 0,
        totalPromoDiscountPaise: 0,
        finalUnitPricePaise: r.unitPricePaise,
        promotionType: null,
        promotionName: null,
        taxPaise: calc.taxPaise,
        lineTotalPaise: calc.lineTotalPaise,
        exceedsStock: r.quantity > r.availableQty,
      };
    });

    const summary = calculateOrderSummary(
      items.map((i) => ({
        subtotalPaise:
          i.originalUnitPricePaise * i.quantity - i.totalPromoDiscountPaise,
        taxPaise: i.taxPaise,
        lineTotalPaise: i.lineTotalPaise,
      })),
      draft.discountPaise,
    );

    return {
      orderId: draft.id,
      orderNumber: draft.orderNumber,
      status: draft.status,
      items,
      ...summary,
      promoSavingsPaise: promoEval.totalPromoSavingsPaise,
      promotions: {
        qualifyingSubtotalPaise: promoEval.qualifyingSubtotalPaise,
        nearExpiryMinCartPaise: promoEval.nearExpiryMinCartPaise,
        nearExpiryUnlocked: promoEval.nearExpiryUnlocked,
        amountToUnlockPaise: promoEval.amountToUnlockPaise,
        nearExpiryOffers: promoEval.nearExpiryOffers,
        slowMovingOffers: promoEval.slowMovingOffers,
      },
    };
  }

  async mutateCart(params: {
    storeId: string;
    conversationId: string;
    customerId?: string;
    operation: CartOperation;
    productId: string;
    quantity?: number;
    wasSubstitutedFromId?: string;
  }): Promise<CartView> {
    const qtyArg = params.quantity ?? 1;
    if (!Number.isInteger(qtyArg) || qtyArg < 0) {
      throw new ValidationError('quantity must be a non-negative integer');
    }

    const [prod] = await this.db
      .select({
        id: products.id,
        name: products.name,
        unit: products.unit,
        pricePaise: products.pricePaise,
        gstRateBps: products.gstRateBps,
      })
      .from(products)
      .where(and(eq(products.storeId, params.storeId), eq(products.id, params.productId)))
      .limit(1);

    if (!prod) throw new NotFoundError('Product not found in store');

    await this.db.transaction(async (tx) => {
      let [draft] = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.storeId, params.storeId),
            eq(orders.conversationId, params.conversationId),
            inArray(orders.status, ['draft', 'DRAFT', 'AWAITING_CONFIRMATION']),
          ),
        )
        .orderBy(desc(orders.createdAt))
        .limit(1)
        .for('update');

      if (!draft) {
        const orderNumber = `ORD-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
        [draft] = await tx
          .insert(orders)
          .values({
            storeId: params.storeId,
            customerId: params.customerId ?? null,
            conversationId: params.conversationId,
            orderNumber,
            status: 'DRAFT',
            idempotencyKey: `cart-${params.conversationId}-${randomUUID().slice(0, 8)}`,
          })
          .returning();
      }

      const [existingItem] = await tx
        .select()
        .from(orderItems)
        .where(and(eq(orderItems.orderId, draft!.id), eq(orderItems.productId, params.productId)))
        .limit(1);

      const currentQty = existingItem?.quantity ?? 0;
      let nextQty = currentQty;

      switch (params.operation) {
        case 'ADD_ITEM':
          nextQty = currentQty + qtyArg;
          break;
        case 'SET_QUANTITY':
          nextQty = qtyArg;
          break;
        case 'REMOVE_ITEM':
          nextQty = 0;
          break;
        case 'INCREMENT_QUANTITY':
          nextQty = currentQty + 1;
          break;
        case 'DECREMENT_QUANTITY':
          nextQty = Math.max(0, currentQty - 1);
          break;
      }

      if (nextQty <= 0) {
        if (existingItem) {
          await tx.delete(orderItems).where(eq(orderItems.id, existingItem.id));
        }
      } else {
        const calc = calculateLineTotals({
          unitPricePaise: prod.pricePaise,
          quantity: nextQty,
          gstRateBps: prod.gstRateBps,
        });

        if (existingItem) {
          await tx
            .update(orderItems)
            .set({
              quantity: nextQty,
              unitPricePaise: prod.pricePaise,
              gstRateBps: prod.gstRateBps,
              taxPaise: calc.taxPaise,
              lineTotalPaise: calc.lineTotalPaise,
              wasSubstitutedFromId:
                params.wasSubstitutedFromId ?? existingItem.wasSubstitutedFromId,
            })
            .where(eq(orderItems.id, existingItem.id));
        } else {
          await tx.insert(orderItems).values({
            storeId: params.storeId,
            orderId: draft!.id,
            productId: prod.id,
            productNameSnapshot: prod.name,
            unitSnapshot: prod.unit,
            quantity: nextQty,
            unitPricePaise: prod.pricePaise,
            gstRateBps: prod.gstRateBps,
            taxPaise: calc.taxPaise,
            lineTotalPaise: calc.lineTotalPaise,
            wasSubstitutedFromId: params.wasSubstitutedFromId ?? null,
          });
        }
      }

      // Recompute draft order totals without deducting inventory
      const remaining = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, draft!.id));

      const summary = calculateOrderSummary(
        remaining.map((r) => ({
          subtotalPaise: r.unitPricePaise * r.quantity,
          taxPaise: r.taxPaise,
          lineTotalPaise: r.lineTotalPaise,
        })),
        draft!.discountPaise,
      );

      await tx
        .update(orders)
        .set({
          subtotalPaise: summary.subtotalPaise,
          taxPaise: summary.taxPaise,
          totalPaise: summary.totalPaise,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, draft!.id));
    });

    const updatedCart = await this.getCart({
      storeId: params.storeId,
      conversationId: params.conversationId,
    });

    this.socketService.emitToConversation(params.conversationId, SOCKET_EVENTS.CART_UPDATED, {
      conversationId: params.conversationId,
      cart: updatedCart,
    });
    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.CART_UPDATED, {
      storeId: params.storeId,
      conversationId: params.conversationId,
      cart: updatedCart,
    });

    return updatedCart;
  }

  async clearCart(params: { storeId: string; conversationId: string }): Promise<CartView> {
    await this.db
      .update(orders)
      .set({ status: 'CANCELLED', updatedAt: new Date() })
      .where(
        and(
          eq(orders.storeId, params.storeId),
          eq(orders.conversationId, params.conversationId),
          inArray(orders.status, ['draft', 'DRAFT', 'AWAITING_CONFIRMATION']),
        ),
      );

    const empty = await this.getCart(params);
    this.socketService.emitToConversation(params.conversationId, SOCKET_EVENTS.CART_UPDATED, {
      conversationId: params.conversationId,
      cart: empty,
    });
    return empty;
  }
}
