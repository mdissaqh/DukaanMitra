import { randomUUID } from 'node:crypto';
import {
  and,
  desc,
  eq,
  inArray,
  sql,
  stores,
  suppliers,
  supplierProducts,
  products,
  inventory,
  purchaseOrders,
  purchaseOrderItems,
  supplierMessages,
  auditLogs,
  type Database,
} from '@dukaanmitra/database';
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  formatUnitLabel,
  SOCKET_EVENTS,
  type ProductUnit,
} from '@dukaanmitra/shared';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import type { SocketService } from '../realtime/socket.js';
import type { InventoryService } from './inventory.service.js';

export class SupplierService {
  private inventoryService?: InventoryService;

  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
  ) {}

  setInventoryService(inventoryService: InventoryService) {
    this.inventoryService = inventoryService;
  }

  async listSuppliers(params: { storeId: string }) {
    return this.db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.storeId, params.storeId), eq(suppliers.isActive, true)));
  }

  async getSupplierDetails(params: { storeId: string; supplierId: string }) {
    const [supplier] = await this.db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.storeId, params.storeId), eq(suppliers.id, params.supplierId)))
      .limit(1);

    if (!supplier) throw new NotFoundError('Supplier not found in this store');
    return supplier;
  }

  async getSupplierProducts(params: { storeId: string; supplierId: string }) {
    await this.getSupplierDetails(params);

    return this.db
      .select({
        productId: products.id,
        sku: products.sku,
        name: products.name,
        unit: products.unit,
        packSize: products.packSize,
        costPricePaise: supplierProducts.costPricePaise,
        minOrderQty: supplierProducts.minOrderQty,
        availableQuantity: supplierProducts.availableQuantity,
        maxSupplyQuantity: supplierProducts.maxSupplyQuantity,
        isActive: supplierProducts.isActive,
        isPreferred: supplierProducts.isPreferred,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
        reorderQuantity: inventory.reorderQuantity,
      })
      .from(supplierProducts)
      .innerJoin(products, eq(supplierProducts.productId, products.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(
        and(
          eq(supplierProducts.storeId, params.storeId),
          eq(supplierProducts.supplierId, params.supplierId),
        ),
      );
  }

  async getSupplierStockRequirements(params: { storeId: string; supplierId?: string }) {
    const [store] = await this.db
      .select({ lowStockThreshold: stores.lowStockThreshold })
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);
    const threshold = store?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;

    const cond = params.supplierId
      ? and(
          eq(supplierProducts.storeId, params.storeId),
          eq(supplierProducts.supplierId, params.supplierId),
          sql`(${inventory.quantityOnHand} < ${threshold} OR ${inventory.quantityOnHand} <= ${inventory.reorderLevel})`,
        )
      : and(
          eq(supplierProducts.storeId, params.storeId),
          eq(supplierProducts.isPreferred, true),
          sql`(${inventory.quantityOnHand} < ${threshold} OR ${inventory.quantityOnHand} <= ${inventory.reorderLevel})`,
        );

    const rows = await this.db
      .select({
        supplierId: suppliers.id,
        supplierName: suppliers.name,
        contactName: suppliers.contactName,
        whatsappNumber: suppliers.whatsappNumber,
        productId: products.id,
        productName: products.name,
        packSize: products.packSize,
        unit: products.unit,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
        reorderQuantity: inventory.reorderQuantity,
        minOrderQty: supplierProducts.minOrderQty,
        costPricePaise: supplierProducts.costPricePaise,
      })
      .from(supplierProducts)
      .innerJoin(suppliers, eq(supplierProducts.supplierId, suppliers.id))
      .innerJoin(products, eq(supplierProducts.productId, products.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(cond);

    return rows.map((r) => ({
      ...r,
      suggestedOrderQty: Math.max(r.reorderQuantity, r.minOrderQty),
    }));
  }

  async listPurchaseOrdersForStore(params: {
    storeId: string;
    supplierId?: string;
    status?: string;
    limit?: number;
  }) {
    const conditions = [eq(purchaseOrders.storeId, params.storeId)];
    if (params.supplierId) {
      conditions.push(eq(purchaseOrders.supplierId, params.supplierId));
    }
    if (params.status) {
      conditions.push(eq(purchaseOrders.status, params.status));
    }

    const poList = await this.db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        storeId: purchaseOrders.storeId,
        storeName: stores.name,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.name,
        status: purchaseOrders.status,
        workflowStatus: purchaseOrders.workflowStatus,
        approvalStatus: purchaseOrders.approvalStatus,
        approvalReason: purchaseOrders.approvalReason,
        notificationDismissedAt: purchaseOrders.notificationDismissedAt,
        currentStockSnapshot: purchaseOrders.currentStockSnapshot,
        thresholdSnapshot: purchaseOrders.thresholdSnapshot,
        triggerSource: purchaseOrders.triggerSource,
        workflowTraceJson: purchaseOrders.workflowTraceJson,
        aiCommunicationJson: purchaseOrders.aiCommunicationJson,
        approvedQuantity: purchaseOrders.approvedQuantity,
        rejectedQuantity: purchaseOrders.rejectedQuantity,
        itemsJson: purchaseOrders.itemsJson,
        estimatedTotalPaise: purchaseOrders.estimatedTotalPaise,
        sentAt: purchaseOrders.sentAt,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
      .innerJoin(stores, eq(purchaseOrders.storeId, stores.id))
      .where(and(...conditions))
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(params.limit ?? 50);

    if (poList.length === 0) return [];

    const poIds = poList.map((p) => p.id);

    const [poItemsRows, poMessages] = await Promise.all([
      this.db
        .select({
          id: purchaseOrderItems.id,
          purchaseOrderId: purchaseOrderItems.purchaseOrderId,
          productId: purchaseOrderItems.productId,
          sku: purchaseOrderItems.skuSnapshot,
          productName: purchaseOrderItems.productNameSnapshot,
          unit: purchaseOrderItems.unitSnapshot,
          requestedQuantity: purchaseOrderItems.requestedQuantity,
          approvedQuantity: purchaseOrderItems.approvedQuantity,
          receivedQuantity: purchaseOrderItems.receivedQuantity,
          unitCostPaise: purchaseOrderItems.unitCostPaise,
          status: purchaseOrderItems.status,
          imageUrl: products.imageUrl,
        })
        .from(purchaseOrderItems)
        .innerJoin(products, eq(purchaseOrderItems.productId, products.id))
        .where(inArray(purchaseOrderItems.purchaseOrderId, poIds)),
      this.db
        .select()
        .from(supplierMessages)
        .where(inArray(supplierMessages.purchaseOrderId, poIds))
        .orderBy(desc(supplierMessages.createdAt)),
    ]);

    const itemsByPo = new Map<string, typeof poItemsRows>();
    for (const row of poItemsRows) {
      const list = itemsByPo.get(row.purchaseOrderId) ?? [];
      list.push(row);
      itemsByPo.set(row.purchaseOrderId, list);
    }

    const msgByPo = new Map<string, { draftBody: string; status: string }>();
    for (const m of poMessages) {
      if (m.purchaseOrderId && !msgByPo.has(m.purchaseOrderId)) {
        msgByPo.set(m.purchaseOrderId, { draftBody: m.draftBody, status: m.status });
      }
    }

    return poList.map((po) => ({
      ...po,
      items: itemsByPo.get(po.id) ?? [],
      messageDraft: msgByPo.get(po.id) ?? null,
    }));
  }

  async draftReorderMessage(params: {
    storeId: string;
    supplierId: string;
    items: Array<{ productId: string; quantity: number }>;
    language?: 'hinglish' | 'english';
  }) {
    if (params.items.length === 0) {
      throw new ValidationError('At least one item is required to draft a reorder message');
    }

    const supplier = await this.getSupplierDetails({
      storeId: params.storeId,
      supplierId: params.supplierId,
    });

    const [store] = await this.db
      .select()
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    const productIds = params.items.map((i) => i.productId);
    const dbProducts = await this.db
      .select({
        id: products.id,
        name: products.name,
        unit: products.unit,
        packSize: products.packSize,
      })
      .from(products)
      .where(and(eq(products.storeId, params.storeId), inArray(products.id, productIds)));

    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
    const lines = params.items.map((item, idx) => {
      const p = prodMap.get(item.productId);
      if (!p) throw new NotFoundError(`Product ${item.productId} not found`);
      const unitLabel = formatUnitLabel(p.unit as ProductUnit, item.quantity);
      const pack = p.packSize ? ` (${p.packSize})` : '';
      return `${idx + 1}. ${p.name}${pack} — ${item.quantity} ${unitLabel}`;
    });

    const lang = params.language ?? 'hinglish';
    const storeName = store?.name ?? 'Our Kirana Store';

    const draftBody =
      lang === 'english'
        ? `Hello ${supplier.contactName},\n\nThis is ${storeName}. Please arrange the following stock for our next delivery:\n${lines.join('\n')}\n\nKindly confirm availability and delivery time.\nThank you!`
        : `Namaste ${supplier.contactName} ji,\n\n${storeName} se bol rahe hain. Agli delivery ke liye yeh stock bhej dijiye:\n${lines.join('\n')}\n\nPlease availability aur time confirm kar dijiyega.\nDhanyawad!`;

    return {
      supplierId: supplier.id,
      supplierName: supplier.name,
      whatsappNumber: supplier.whatsappNumber,
      language: lang,
      draftBody,
      mode: 'draft_only' as const,
    };
  }

  async createPurchaseOrderDraft(params: {
    storeId: string;
    supplierId: string;
    items: Array<{ productId: string; quantity: number }>;
    language?: 'hinglish' | 'english';
    idempotencyKey?: string;
  }) {
    if (params.items.length === 0) {
      throw new ValidationError('Purchase order draft requires at least one item');
    }

    const supplier = await this.getSupplierDetails({
      storeId: params.storeId,
      supplierId: params.supplierId,
    });

    const draft = await this.draftReorderMessage({
      storeId: params.storeId,
      supplierId: params.supplierId,
      items: params.items,
      language: params.language,
    });

    const productIds = params.items.map((i) => i.productId);
    const spRows = await this.db
      .select()
      .from(supplierProducts)
      .where(
        and(
          eq(supplierProducts.storeId, params.storeId),
          eq(supplierProducts.supplierId, params.supplierId),
          inArray(supplierProducts.productId, productIds),
        ),
      );
    const costMap = new Map(spRows.map((sp) => [sp.productId, sp.costPricePaise]));

    const prodRows = await this.db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        unit: products.unit,
        pricePaise: products.pricePaise,
      })
      .from(products)
      .where(and(eq(products.storeId, params.storeId), inArray(products.id, productIds)));
    const prodMap = new Map(prodRows.map((p) => [p.id, p]));

    let estimatedTotalPaise = 0;
    for (const item of params.items) {
      const p = prodMap.get(item.productId);
      if (!p) throw new NotFoundError(`Product ${item.productId} not found`);
      const unitCost = costMap.get(item.productId) ?? Math.round(p.pricePaise * 0.85);
      estimatedTotalPaise += unitCost * item.quantity;
    }

    const idemKey = params.idempotencyKey ?? `po-${randomUUID()}`;
    const poNumber = `PO-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

    const created = await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(eq(purchaseOrders.storeId, params.storeId), eq(purchaseOrders.idempotencyKey, idemKey)),
        )
        .limit(1);
      if (existing) return existing;

      const [po] = await tx
        .insert(purchaseOrders)
        .values({
          storeId: params.storeId,
          supplierId: supplier.id,
          poNumber,
          status: 'drafted',
          itemsJson: params.items,
          estimatedTotalPaise,
          idempotencyKey: idemKey,
        })
        .returning();

      await tx.insert(purchaseOrderItems).values(
        params.items.map((item) => {
          const p = prodMap.get(item.productId)!;
          const unitCostPaise = costMap.get(item.productId) ?? Math.round(p.pricePaise * 0.85);
          return {
            storeId: params.storeId,
            purchaseOrderId: po!.id,
            productId: p.id,
            skuSnapshot: p.sku,
            productNameSnapshot: p.name,
            unitSnapshot: p.unit,
            requestedQuantity: item.quantity,
            approvedQuantity: 0,
            receivedQuantity: 0,
            unitCostPaise,
            status: 'PENDING',
          };
        }),
      );

      await tx.insert(supplierMessages).values({
        storeId: params.storeId,
        supplierId: supplier.id,
        purchaseOrderId: po!.id,
        language: draft.language,
        draftBody: draft.draftBody,
        status: 'draft',
      });

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'mcp_tool',
        actorId: 'suppliers-mcp',
        action: 'PURCHASE_ORDER_DRAFTED',
        entityType: 'purchase_order',
        entityId: po!.id,
        idempotencyKey: idemKey,
        metadataJson: { supplierId: supplier.id, estimatedTotalPaise },
      });

      return po!;
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.SUPPLIER_PO_CREATED, {
      storeId: params.storeId,
      purchaseOrderId: created.id,
      poNumber: created.poNumber,
      supplierName: supplier.name,
      status: created.status,
    });
    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.SUPPLIER_DRAFT_CREATED, {
      storeId: params.storeId,
      reorderId: created.id,
      supplierName: supplier.name,
      status: created.status,
    });
    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
      storeId: params.storeId,
      reason: 'supplier_draft_created',
    });

    return {
      purchaseOrderId: created.id,
      poNumber: created.poNumber,
      supplierId: supplier.id,
      supplierName: supplier.name,
      status: created.status,
      estimatedTotalPaise: created.estimatedTotalPaise,
      draftMessage: draft.draftBody,
    };
  }

  async getPurchaseOrder(params: { storeId: string; purchaseOrderId?: string; poNumber?: string }) {
    if (!params.purchaseOrderId && !params.poNumber) {
      throw new ValidationError('Provide purchaseOrderId or poNumber');
    }

    const cond = params.purchaseOrderId
      ? and(eq(purchaseOrders.storeId, params.storeId), eq(purchaseOrders.id, params.purchaseOrderId))
      : and(eq(purchaseOrders.storeId, params.storeId), eq(purchaseOrders.poNumber, params.poNumber!));

    const [po] = await this.db.select().from(purchaseOrders).where(cond).limit(1);
    if (!po) throw new NotFoundError('Purchase order not found');

    const [supplier] = await this.db
      .select()
      .from(suppliers)
      .where(eq(suppliers.id, po.supplierId))
      .limit(1);

    const items = await this.db
      .select({
        id: purchaseOrderItems.id,
        productId: purchaseOrderItems.productId,
        sku: purchaseOrderItems.skuSnapshot,
        productName: purchaseOrderItems.productNameSnapshot,
        unit: purchaseOrderItems.unitSnapshot,
        requestedQuantity: purchaseOrderItems.requestedQuantity,
        approvedQuantity: purchaseOrderItems.approvedQuantity,
        receivedQuantity: purchaseOrderItems.receivedQuantity,
        unitCostPaise: purchaseOrderItems.unitCostPaise,
        status: purchaseOrderItems.status,
        note: purchaseOrderItems.note,
        imageUrl: products.imageUrl,
        currentStockQty: inventory.quantityOnHand,
      })
      .from(purchaseOrderItems)
      .innerJoin(products, eq(purchaseOrderItems.productId, products.id))
      .innerJoin(inventory, eq(inventory.productId, products.id))
      .where(eq(purchaseOrderItems.purchaseOrderId, po.id));

    const messages = await this.db
      .select()
      .from(supplierMessages)
      .where(eq(supplierMessages.purchaseOrderId, po.id));

    return { purchaseOrder: po, supplier: supplier ?? null, items, messages };
  }

  async approvePurchaseOrder(params: {
    storeId: string;
    purchaseOrderId: string;
    supplierId: string;
    items: Array<{
      productId: string;
      requestedQuantity: number;
      approvedQuantity: number;
      unit: string;
      status: 'APPROVED' | 'PARTIALLY_APPROVED' | 'UNAVAILABLE';
      note?: string;
      batches?: Array<{
        batchNumber?: string;
        quantity: number;
        expiryDate?: string | null;
      }>;
    }>;
    actorId: string;
  }) {
    const now = new Date();

    const txRes = await this.db.transaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.storeId, params.storeId),
            eq(purchaseOrders.id, params.purchaseOrderId),
          ),
        )
        .for('update');

      if (!po) throw new NotFoundError('Purchase order not found');
      if (po.supplierId !== params.supplierId) {
        throw new ValidationError('Supplier ID does not match this purchase order');
      }
      if (po.status === 'RECEIVED') {
        return { alreadyProcessed: true as const, po, autoReceive: false };
      }

      const dbItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(eq(purchaseOrderItems.purchaseOrderId, po.id));
      const itemByProd = new Map(dbItems.map((i) => [i.productId, i]));

      let anyPartial = false;
      let anyApproved = false;

      for (const reqItem of params.items) {
        const dbItem = itemByProd.get(reqItem.productId);
        if (!dbItem) {
          throw new ValidationError(`Product ${reqItem.productId} does not belong to this PO`);
        }
        if (reqItem.approvedQuantity > dbItem.requestedQuantity) {
          throw new ValidationError(
            `Approved quantity (${reqItem.approvedQuantity}) cannot exceed requested (${dbItem.requestedQuantity}) for ${dbItem.productNameSnapshot}`,
          );
        }
        if (reqItem.unit !== dbItem.unitSnapshot) {
          throw new ValidationError(
            `Unit mismatch for ${dbItem.productNameSnapshot}: expected ${dbItem.unitSnapshot}, got ${reqItem.unit}`,
          );
        }

        if (reqItem.approvedQuantity > 0) anyApproved = true;
        if (reqItem.approvedQuantity < dbItem.requestedQuantity) anyPartial = true;

        const normalizedBatches = (reqItem.batches ?? []).map((b, idx) => ({
          batchNumber: b.batchNumber?.trim() || `${po.poNumber}-B${idx + 1}`,
          quantity: b.quantity,
          expiryDate: b.expiryDate ? b.expiryDate.slice(0, 10) : null,
        }));
        if (normalizedBatches.length > 0) {
          const batchSum = normalizedBatches.reduce((s, b) => s + b.quantity, 0);
          if (batchSum !== reqItem.approvedQuantity) {
            throw new ValidationError(
              `Batch quantities (${batchSum}) must equal approved quantity (${reqItem.approvedQuantity}) for ${dbItem.productNameSnapshot}`,
            );
          }
        }

        await tx
          .update(purchaseOrderItems)
          .set({
            approvedQuantity: reqItem.approvedQuantity,
            supplierBatchesJson: normalizedBatches,
            status: reqItem.status,
            note: reqItem.note ?? null,
            updatedAt: now,
          })
          .where(eq(purchaseOrderItems.id, dbItem.id));
      }

      const nextStatus = !anyApproved
        ? 'UNAVAILABLE'
        : anyPartial
          ? 'PARTIALLY_APPROVED'
          : 'APPROVED';

      const existingTrace = Array.isArray(po.workflowTraceJson)
        ? (po.workflowTraceJson as Array<Record<string, unknown>>)
        : [];

      const nextTrace = [
        ...existingTrace,
        {
          step: 'SUPPLIER_APPROVED',
          label: `Supplier confirmed quantities (${nextStatus})`,
          timestamp: now.toISOString(),
        },
      ];

      const [updatedPo] = await tx
        .update(purchaseOrders)
        .set({
          status: nextStatus,
          workflowTraceJson: nextTrace,
          updatedAt: now,
        })
        .where(eq(purchaseOrders.id, po.id))
        .returning();

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'system',
        actorId: params.actorId,
        action: 'PURCHASE_ORDER_APPROVED',
        entityType: 'purchase_order',
        entityId: po.id,
        metadataJson: { status: nextStatus, items: params.items },
      });

      const [store] = await tx
        .select({ autoReceiveOnApproval: stores.autoReceiveOnApproval })
        .from(stores)
        .where(eq(stores.id, params.storeId))
        .limit(1);

      return {
        alreadyProcessed: false as const,
        po: updatedPo!,
        autoReceive: Boolean(store?.autoReceiveOnApproval) && anyApproved,
      };
    });

    if (!txRes.alreadyProcessed) {
      const eventName =
        txRes.po.status === 'UNAVAILABLE'
          ? SOCKET_EVENTS.PURCHASE_ORDER_REJECTED
          : SOCKET_EVENTS.PURCHASE_ORDER_APPROVED;
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.SUPPLIER_PO_APPROVED, {
        storeId: params.storeId,
        purchaseOrderId: txRes.po.id,
        poNumber: txRes.po.poNumber,
        status: txRes.po.status,
      });
      this.socketService.emitToStore(params.storeId, eventName, {
        storeId: params.storeId,
        purchaseOrderId: txRes.po.id,
        poNumber: txRes.po.poNumber,
        status: txRes.po.status,
      });
      this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
        storeId: params.storeId,
        reason: 'purchase_order_updated',
      });

      if (txRes.autoReceive && this.inventoryService) {
        await this.inventoryService.receivePurchaseOrderItems({
          storeId: params.storeId,
          purchaseOrderId: txRes.po.id,
          actorId: params.actorId,
        });
      }
    }

    return this.getPurchaseOrder({
      storeId: params.storeId,
      purchaseOrderId: params.purchaseOrderId,
    });
  }

  async rejectPurchaseOrder(params: {
    storeId: string;
    purchaseOrderId: string;
    reason?: string;
    actorId: string;
  }) {
    const now = new Date();
    const rejectedPo = await this.db.transaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.storeId, params.storeId),
            eq(purchaseOrders.id, params.purchaseOrderId),
          ),
        )
        .for('update');

      if (!po) throw new NotFoundError('Purchase order not found');
      if (po.status === 'received' || po.status === 'RECEIVED') {
        throw new ConflictError('Cannot reject a purchase order that has already been received');
      }

      await tx
        .update(purchaseOrderItems)
        .set({
          approvedQuantity: 0,
          status: 'UNAVAILABLE',
          note: params.reason ?? 'Rejected by supplier',
          updatedAt: now,
        })
        .where(eq(purchaseOrderItems.purchaseOrderId, po.id));

      const existingTrace = Array.isArray(po.workflowTraceJson)
        ? (po.workflowTraceJson as Array<Record<string, unknown>>)
        : [];

      const [updated] = await tx
        .update(purchaseOrders)
        .set({
          status: 'REJECTED',
          workflowTraceJson: [
            ...existingTrace,
            {
              step: 'SUPPLIER_REJECTED',
              label: params.reason
                ? `Supplier rejected PO: ${params.reason}`
                : 'Supplier rejected PO',
              timestamp: now.toISOString(),
            },
          ],
          updatedAt: now,
        })
        .where(eq(purchaseOrders.id, po.id))
        .returning();

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'supplier',
        actorId: params.actorId,
        action: 'PURCHASE_ORDER_REJECTED',
        entityType: 'purchase_order',
        entityId: po.id,
        metadataJson: {
          poNumber: po.poNumber,
          reason: params.reason ?? null,
        },
      });

      return updated!;
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.PURCHASE_ORDER_REJECTED, {
      storeId: params.storeId,
      purchaseOrderId: rejectedPo.id,
      poNumber: rejectedPo.poNumber,
      status: rejectedPo.status,
      reason: params.reason,
    });
    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
      storeId: params.storeId,
      reason: 'purchase_order_rejected',
    });

    return this.getPurchaseOrder({
      storeId: params.storeId,
      purchaseOrderId: params.purchaseOrderId,
    });
  }

  async markReorderSent(params: {
    storeId: string;
    purchaseOrderId: string;
    confirmedByUser: boolean;
    actorId: string;
    customMessage?: string;
  }) {
    if (!params.confirmedByUser) {
      throw new ValidationError('Explicit user confirmation is required before marking reorder sent');
    }

    const now = new Date();
    const updated = await this.db.transaction(async (tx) => {
      const [po] = await tx
        .select()
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.storeId, params.storeId),
            eq(purchaseOrders.id, params.purchaseOrderId),
          ),
        )
        .for('update');

      if (!po) throw new NotFoundError('Purchase order not found');
      if (po.status === 'cancelled') {
        throw new ConflictError('Cannot send a cancelled purchase order');
      }

      const [nextPo] = await tx
        .update(purchaseOrders)
        .set({ status: 'sent', sentAt: now, updatedAt: now })
        .where(eq(purchaseOrders.id, po.id))
        .returning();

      await tx
        .update(supplierMessages)
        .set({
          ...(params.customMessage?.trim()
            ? { draftBody: params.customMessage.trim() }
            : {}),
          status: 'sent',
          sentAt: now,
          updatedAt: now,
        })
        .where(eq(supplierMessages.purchaseOrderId, po.id));

      await tx.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'owner',
        actorId: params.actorId,
        action: 'REORDER_MARKED_SENT',
        entityType: 'purchase_order',
        entityId: po.id,
        metadataJson: { mode: 'simulated_local_adapter' },
      });

      return nextPo!;
    });

    this.socketService.emitToStore(params.storeId, SOCKET_EVENTS.SUPPLIER_DRAFT_CREATED, {
      storeId: params.storeId,
      reorderId: updated.id,
      supplierName: updated.supplierId,
      status: updated.status,
    });

    return {
      purchaseOrderId: updated.id,
      poNumber: updated.poNumber,
      status: updated.status,
      sentAt: updated.sentAt,
      deliveryAdapter: 'simulated_draft_copy',
    };
  }

  async listActiveReorderNotifications(params: { storeId: string }) {
    const allPos = await this.listPurchaseOrdersForStore({
      storeId: params.storeId,
      limit: 30,
    });

    return allPos
      .filter((po) => po.triggerSource === 'auto_low_stock' && !po.notificationDismissedAt)
      .map((po) => {
        const firstItem = po.items?.[0];
        const requestedQuantity = firstItem?.requestedQuantity ?? 0;
        const approvedQuantity = po.approvedQuantity ?? firstItem?.approvedQuantity ?? null;
        const unfulfilledQuantity =
          approvedQuantity !== null ? Math.max(0, requestedQuantity - approvedQuantity) : null;
        return {
          purchaseOrderId: po.id,
          poNumber: po.poNumber,
          supplierId: po.supplierId,
          supplierName: po.supplierName,
          productId: firstItem?.productId ?? null,
          productName: firstItem?.productName ?? 'Store Product',
          unit: firstItem?.unit ?? 'units',
          currentStock: po.currentStockSnapshot ?? null,
          reorderThreshold: po.thresholdSnapshot ?? DEFAULT_LOW_STOCK_THRESHOLD,
          requestedQuantity,
          approvedQuantity,
          unfulfilledQuantity,
          status: po.status,
          workflowStatus: po.workflowStatus,
          approvalStatus: po.approvalStatus,
          approvalReason: po.approvalReason,
          aiCommunicationJson: po.aiCommunicationJson,
          createdAt: po.createdAt,
        };
      });
  }

  async dismissReorderNotification(params: { storeId: string; purchaseOrderId: string }) {
    const [updated] = await this.db
      .update(purchaseOrders)
      .set({
        notificationDismissedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(purchaseOrders.storeId, params.storeId),
          eq(purchaseOrders.id, params.purchaseOrderId),
        ),
      )
      .returning({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        notificationDismissedAt: purchaseOrders.notificationDismissedAt,
      });

    if (!updated) {
      throw new NotFoundError('Purchase order not found in this store');
    }

    return updated;
  }
}
