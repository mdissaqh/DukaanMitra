import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  sql,
  inventory,
  products,
  purchaseOrders,
  purchaseOrderItems,
  lowStockAlerts,
  stores,
  supplierProducts,
  suppliers,
  auditLogs,
  outboxEvents,
  type Database,
} from '@dukaanmitra/database';
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  SOCKET_EVENTS,
  type AiCommunicationMessage,
} from '@dukaanmitra/shared';
import { ConflictError, NotFoundError } from '../lib/errors.js';
import type { McpClientManager } from '../mcp/client/manager.js';
import type { SocketService } from '../realtime/socket.js';
import type { SupplierService } from './supplier.service.js';
import type { SupplierAgent } from '../agent/supplier.agent.js';

export interface ReorderTraceStep {
  step:
    | 'LOW_STOCK_DETECTED'
    | 'REORDER_TRIGGERED'
    | 'SUPPLIER_IDENTIFIED'
    | 'SUPPLIER_MCP_INVOKED'
    | 'PURCHASE_ORDER_CREATED'
    | 'SUPPLIER_MESSAGE_GENERATED'
    | 'AWAITING_SUPPLIER_APPROVAL'
    | 'SUPPLIER_EVALUATING'
    | 'SUPPLIER_RESPONDED'
    | 'PROCESSING_APPROVAL'
    | 'RECEIVING_GOODS'
    | 'COMPLETED'
    | 'SENT_TO_SUPPLIER'
    | 'FAILED';
  label: string;
  timestamp: string;
  detail?: string;
}

export interface AutomatedReorderResult {
  triggered: boolean;
  purchaseOrderId?: string;
  poNumber?: string;
  supplierId?: string;
  supplierName?: string;
  productId: string;
  productName: string;
  currentQty: number;
  reorderQty: number;
  approvedQty?: number;
  status: string;
  workflowStatus?: string;
  deliveryMode: 'draft_simulation' | 'whatsapp_cloud_api';
  communication?: AiCommunicationMessage[];
}

export class ReorderAutomationService {
  private supplierAgent?: SupplierAgent;

  constructor(
    private readonly db: Database,
    private readonly socketService: SocketService,
    private readonly logger: FastifyBaseLogger,
    private readonly supplierService: SupplierService,
    private readonly getMcpClient: () => McpClientManager | undefined,
    private readonly externalConfig: {
      whatsappToken?: string;
      whatsappPhoneId?: string;
    } = {},
  ) {}

  setSupplierAgent(agent: SupplierAgent) {
    this.supplierAgent = agent;
  }

  async processLowStockProducts(params: {
    storeId: string;
    productIds: string[];
    conversationId?: string;
    awaitSupplierAgent?: boolean;
  }): Promise<AutomatedReorderResult[]> {
    if (params.productIds.length === 0) return [];

    const [store] = await this.db
      .select()
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    if (!store) return [];

    const lowStockThreshold = store.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
    const results: AutomatedReorderResult[] = [];

    for (const productId of params.productIds) {
      try {
        const res = await this.processSingleProduct({
          storeId: params.storeId,
          productId,
          automationMode: store.reorderAutomationMode,
          autoReceiveOnApproval: store.autoReceiveOnApproval,
          lowStockThreshold,
          conversationId: params.conversationId,
          awaitSupplierAgent: params.awaitSupplierAgent,
        });
        if (res) results.push(res);
      } catch (err) {
        this.logger.error({ err, storeId: params.storeId, productId }, 'Auto-reorder failed');
      }
    }

    return results;
  }

  async runLiveDemoReorder(params: {
    storeId: string;
    productId?: string;
  }): Promise<AutomatedReorderResult> {
    const [store] = await this.db
      .select()
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    if (!store) {
      throw new Error('Store not found');
    }

    const threshold = store.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
    let targetProductId = params.productId;

    if (!targetProductId) {
      // Prefer a product already below threshold without an open PO
      const lowRows = await this.db
        .select({
          productId: products.id,
          quantityOnHand: inventory.quantityOnHand,
        })
        .from(inventory)
        .innerJoin(products, eq(inventory.productId, products.id))
        .innerJoin(supplierProducts, eq(supplierProducts.productId, products.id))
        .where(
          and(
            eq(inventory.storeId, params.storeId),
            eq(products.isActive, true),
            eq(inventory.autoReorderEnabled, true),
            sql`${inventory.quantityOnHand} < ${threshold}`,
          ),
        )
        .orderBy(asc(inventory.quantityOnHand))
        .limit(1);

      if (lowRows[0]) {
        targetProductId = lowRows[0].productId;
      } else {
        // Pick lowest-stock active supplier-linked product and adjust it below threshold for live demo
        const [candidate] = await this.db
          .select({
            productId: products.id,
            name: products.name,
            quantityOnHand: inventory.quantityOnHand,
          })
          .from(inventory)
          .innerJoin(products, eq(inventory.productId, products.id))
          .innerJoin(supplierProducts, eq(supplierProducts.productId, products.id))
          .where(
            and(
              eq(inventory.storeId, params.storeId),
              eq(products.isActive, true),
              eq(inventory.autoReorderEnabled, true),
            ),
          )
          .orderBy(asc(inventory.quantityOnHand))
          .limit(1);

        if (!candidate) {
          throw new Error('No supplier-linked product available for live reorder demo');
        }
        targetProductId = candidate.productId;
        if (candidate.quantityOnHand >= threshold) {
          await this.db
            .update(inventory)
            .set({ quantityOnHand: Math.max(2, threshold - 4), updatedAt: new Date() })
            .where(
              and(eq(inventory.storeId, params.storeId), eq(inventory.productId, targetProductId)),
            );
        }
      }
    }

    const res = await this.processSingleProduct({
      storeId: params.storeId,
      productId: targetProductId,
      automationMode: store.reorderAutomationMode,
      autoReceiveOnApproval: store.autoReceiveOnApproval,
      lowStockThreshold: threshold,
      forceEvaluateExisting: true,
      awaitSupplierAgent: true,
    });

    if (!res) {
      throw new Error('Selected product did not qualify for reorder');
    }

    return res;
  }

  async startLiveDemoForPurchaseOrder(params: {
    storeId: string;
    purchaseOrderId: string;
    skipGemini?: boolean;
  }): Promise<{
    alreadyCompleted: boolean;
    reorder: AutomatedReorderResult;
  }> {
    if (!this.supplierAgent) {
      throw new Error('Supplier Agent is not initialized');
    }

    // Atomic transition: only one caller can move AWAITING_DEMO_START -> IN_PROGRESS
    const [claimed] = await this.db
      .update(purchaseOrders)
      .set({ workflowStatus: 'IN_PROGRESS', updatedAt: new Date() })
      .where(
        and(
          eq(purchaseOrders.id, params.purchaseOrderId),
          eq(purchaseOrders.storeId, params.storeId),
          eq(purchaseOrders.workflowStatus, 'AWAITING_DEMO_START'),
        ),
      )
      .returning();

    if (!claimed) {
      const [existing] = await this.db
        .select()
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.id, params.purchaseOrderId),
            eq(purchaseOrders.storeId, params.storeId),
          ),
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError('Purchase order not found');
      }

      const [poItem] = await this.db
        .select()
        .from(purchaseOrderItems)
        .where(eq(purchaseOrderItems.purchaseOrderId, existing.id))
        .limit(1);

      const [supplierRow] = await this.db
        .select({ name: suppliers.name })
        .from(suppliers)
        .where(eq(suppliers.id, existing.supplierId))
        .limit(1);

      if (existing.workflowStatus === 'IN_PROGRESS') {
        throw new ConflictError('Live reorder demonstration is already in progress');
      }

      if (existing.workflowStatus === 'COMPLETED') {
        return {
          alreadyCompleted: true,
          reorder: {
            triggered: false,
            purchaseOrderId: existing.id,
            poNumber: existing.poNumber,
            supplierId: existing.supplierId,
            supplierName: supplierRow?.name ?? 'Supplier',
            productId: poItem?.productId ?? '',
            productName: poItem?.productNameSnapshot ?? 'Product',
            currentQty: existing.currentStockSnapshot ?? 0,
            reorderQty: poItem?.requestedQuantity ?? 0,
            approvedQty: existing.approvedQuantity ?? poItem?.approvedQuantity ?? undefined,
            status: existing.status,
            workflowStatus: existing.workflowStatus,
            deliveryMode: 'draft_simulation',
            communication: Array.isArray(existing.aiCommunicationJson)
              ? (existing.aiCommunicationJson as AiCommunicationMessage[])
              : [],
          },
        };
      }

      throw new ConflictError(
        `Purchase order cannot start live demo from state ${existing.workflowStatus}`,
      );
    }

    const [store] = await this.db
      .select({ autoReceiveOnApproval: stores.autoReceiveOnApproval })
      .from(stores)
      .where(eq(stores.id, params.storeId))
      .limit(1);

    const [poItem] = await this.db
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.purchaseOrderId, claimed.id))
      .limit(1);

    const [supplierRow] = await this.db
      .select({ name: suppliers.name })
      .from(suppliers)
      .where(eq(suppliers.id, claimed.supplierId))
      .limit(1);

    const [prod] = poItem
      ? await this.db
          .select({ name: products.name, sku: products.sku, unit: products.unit })
          .from(products)
          .where(eq(products.id, poItem.productId))
          .limit(1)
      : [undefined];

    const productName = prod?.name ?? poItem?.productNameSnapshot ?? 'Product';
    const sku = prod?.sku ?? poItem?.skuSnapshot ?? '';
    const unit = prod?.unit ?? poItem?.unitSnapshot ?? 'units';
    const requestedQty = poItem?.requestedQuantity ?? 0;
    const currentQty = claimed.currentStockSnapshot ?? 0;
    const threshold = claimed.thresholdSnapshot ?? DEFAULT_LOW_STOCK_THRESHOLD;
    const supplierName = supplierRow?.name ?? 'Supplier';

    const storeDetectMsg: AiCommunicationMessage = {
      id: randomUUID(),
      senderRole: 'store_agent',
      senderName: 'AI Store Agent',
      stage: 'LOW_STOCK_DETECTED',
      content: `Stock for ${productName} has fallen to ${currentQty} ${unit} (below our minimum threshold of ${threshold}). I'm requesting replenishment from ${supplierName}.`,
      timestamp: new Date().toISOString(),
      purchaseOrderId: claimed.id,
      poNumber: claimed.poNumber,
    };

    const storeRequestMsg: AiCommunicationMessage = {
      id: randomUUID(),
      senderRole: 'store_agent',
      senderName: 'AI Store Agent',
      stage: 'REQUEST_SENT',
      content: `Sending purchase order ${claimed.poNumber} for ${requestedQty} ${unit} to ${supplierName}.`,
      timestamp: new Date().toISOString(),
      purchaseOrderId: claimed.id,
      poNumber: claimed.poNumber,
    };

    const existingTrace = Array.isArray(claimed.workflowTraceJson)
      ? (claimed.workflowTraceJson as ReorderTraceStep[])
      : [];

    const initialMessages = [storeDetectMsg, storeRequestMsg];

    await this.db
      .update(purchaseOrders)
      .set({
        aiCommunicationJson: initialMessages,
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, claimed.id));

    this.emitWorkflowEvent(params.storeId, claimed.supplierId, SOCKET_EVENTS.REORDER_REQUEST_SENT, {
      storeId: params.storeId,
      purchaseOrderId: claimed.id,
      poNumber: claimed.poNumber,
      productId: poItem?.productId ?? '',
      productName,
      sku,
      unit,
      requestedQuantity: requestedQty,
      reorderQty: requestedQty,
      approvedQuantity: null,
      unfulfilledQuantity: null,
      supplierId: claimed.supplierId,
      supplierName,
      status: claimed.status,
      workflowStatus: 'IN_PROGRESS',
      eventType: SOCKET_EVENTS.REORDER_REQUEST_SENT,
      message: storeRequestMsg,
    });

    try {
      const result = await this.runAutonomousSupplierNegotiation({
        storeId: params.storeId,
        purchaseOrderId: claimed.id,
        poNumber: claimed.poNumber,
        productId: poItem?.productId ?? '',
        productName,
        sku,
        unit,
        currentQty,
        supplierId: claimed.supplierId,
        autoReceiveOnApproval: Boolean(store?.autoReceiveOnApproval),
        existingTrace,
        initialMessages,
        skipGemini: params.skipGemini,
      });

      return { alreadyCompleted: false, reorder: result };
    } catch (err) {
      await this.db
        .update(purchaseOrders)
        .set({ workflowStatus: 'FAILED', updatedAt: new Date() })
        .where(eq(purchaseOrders.id, claimed.id));
      this.emitWorkflowEvent(params.storeId, claimed.supplierId, SOCKET_EVENTS.REORDER_FAILED, {
        storeId: params.storeId,
        purchaseOrderId: claimed.id,
        poNumber: claimed.poNumber,
        productName,
        supplierName,
        reason: err instanceof Error ? err.message : 'Negotiation failed',
        workflowStatus: 'FAILED',
      });
      throw err;
    }
  }

  private emitWorkflowEvent(
    storeId: string,
    supplierId: string | undefined,
    event: string,
    payload: Record<string, unknown>,
  ) {
    this.socketService.emitToStore(storeId, event, payload);
    if (supplierId) {
      this.socketService.emitToSupplier(supplierId, event, payload);
    }
  }

  private async processSingleProduct(params: {
    storeId: string;
    productId: string;
    automationMode: string;
    autoReceiveOnApproval: boolean;
    lowStockThreshold: number;
    conversationId?: string;
    forceEvaluateExisting?: boolean;
    awaitSupplierAgent?: boolean;
  }): Promise<AutomatedReorderResult | null> {
    const workflowId = randomUUID();
    const [prodInv] = await this.db
      .select({
        productId: products.id,
        sku: products.sku,
        unit: products.unit,
        productName: products.name,
        quantityOnHand: inventory.quantityOnHand,
        reorderLevel: inventory.reorderLevel,
        targetStockQty: inventory.targetStockQty,
        reorderQuantity: inventory.reorderQuantity,
        autoReorderEnabled: inventory.autoReorderEnabled,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id))
      .where(and(eq(inventory.storeId, params.storeId), eq(inventory.productId, params.productId)))
      .limit(1);

    if (!prodInv || !prodInv.autoReorderEnabled) return null;
    // Strict low-stock reorder rule: trigger when available_stock < configured threshold (default 10)
    if (prodInv.quantityOnHand >= params.lowStockThreshold) return null;

    this.logger.info(
      {
        stage: 'LOW_STOCK_DETECTED',
        workflowId,
        storeId: params.storeId,
        productId: prodInv.productId,
        sku: prodInv.sku,
        availableStock: prodInv.quantityOnHand,
        threshold: params.lowStockThreshold,
      },
      'LOW_STOCK_DETECTED',
    );

    const pendingStatuses = [
      'suggested',
      'drafted',
      'PURCHASE_ORDER_CREATED',
      'AWAITING_SUPPLIER_APPROVAL',
      'SENT_TO_SUPPLIER',
      'sent',
    ];

    const openItemRows = await this.db
      .select({
        poId: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        supplierId: purchaseOrders.supplierId,
        status: purchaseOrders.status,
      })
      .from(purchaseOrderItems)
      .innerJoin(purchaseOrders, eq(purchaseOrderItems.purchaseOrderId, purchaseOrders.id))
      .where(
        and(
          eq(purchaseOrders.storeId, params.storeId),
          eq(purchaseOrderItems.productId, params.productId),
          inArray(purchaseOrders.status, pendingStatuses),
        ),
      )
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(1);

    const openPos =
      openItemRows.length > 0
        ? []
        : await this.db
            .select()
            .from(purchaseOrders)
            .where(
              and(
                eq(purchaseOrders.storeId, params.storeId),
                inArray(purchaseOrders.status, pendingStatuses),
              ),
            )
            .orderBy(desc(purchaseOrders.createdAt))
            .limit(20);

    const legacyPendingPo = openPos.find((po) => {
      const items = Array.isArray(po.itemsJson)
        ? (po.itemsJson as Array<{ productId?: string }>)
        : [];
      return items.some((i) => i.productId === params.productId);
    });

    const existingPending =
      openItemRows[0] ??
      (legacyPendingPo
        ? {
            poId: legacyPendingPo.id,
            poNumber: legacyPendingPo.poNumber,
            supplierId: legacyPendingPo.supplierId,
            status: legacyPendingPo.status,
          }
        : null);

    if (existingPending && !params.forceEvaluateExisting) {
      return {
        triggered: false,
        purchaseOrderId: existingPending.poId,
        poNumber: existingPending.poNumber,
        supplierId: existingPending.supplierId,
        productId: params.productId,
        productName: prodInv.productName,
        currentQty: prodInv.quantityOnHand,
        reorderQty: 0,
        status: existingPending.status,
        deliveryMode: 'draft_simulation',
      };
    }

    if (existingPending && params.forceEvaluateExisting && this.supplierAgent) {
      // Run supplier agent evaluation on the existing pending PO
      return this.runAutonomousSupplierNegotiation({
        storeId: params.storeId,
        purchaseOrderId: existingPending.poId,
        poNumber: existingPending.poNumber,
        productId: prodInv.productId,
        productName: prodInv.productName,
        sku: prodInv.sku,
        unit: prodInv.unit,
        currentQty: prodInv.quantityOnHand,
        supplierId: existingPending.supplierId,
        autoReceiveOnApproval: params.autoReceiveOnApproval,
        existingTrace: [],
      });
    }

    this.emitWorkflowEvent(params.storeId, undefined, SOCKET_EVENTS.REORDER_DETECTED, {
      workflowId,
      storeId: params.storeId,
      productId: prodInv.productId,
      productName: prodInv.productName,
      sku: prodInv.sku,
      currentQty: prodInv.quantityOnHand,
      threshold: params.lowStockThreshold,
      workflowStatus: 'DETECTING_LOW_STOCK',
    });

    // Find assigned active supplier for this product
    const [sp] = await this.db
      .select({
        supplierId: suppliers.id,
        supplierName: suppliers.name,
        isActive: suppliers.isActive,
        minOrderQty: supplierProducts.minOrderQty,
      })
      .from(supplierProducts)
      .innerJoin(suppliers, eq(supplierProducts.supplierId, suppliers.id))
      .where(
        and(
          eq(supplierProducts.storeId, params.storeId),
          eq(supplierProducts.productId, params.productId),
          eq(suppliers.isActive, true),
        ),
      )
      .orderBy(desc(supplierProducts.isPreferred))
      .limit(1);

    if (!sp || !sp.supplierId) {
      await this.db.insert(auditLogs).values({
        storeId: params.storeId,
        actorType: 'system',
        actorId: 'reorder-automation',
        action: 'AUTO_REORDER_MISSING_SUPPLIER',
        entityType: 'product',
        entityId: params.productId,
        metadataJson: {
          productName: prodInv.productName,
          currentQty: prodInv.quantityOnHand,
          reason: 'No active supplier assigned to product in supplier_products',
        },
      });

      const [existingAlert] = await this.db
        .select()
        .from(lowStockAlerts)
        .where(
          and(
            eq(lowStockAlerts.storeId, params.storeId),
            eq(lowStockAlerts.productId, params.productId),
            eq(lowStockAlerts.status, 'open'),
          ),
        )
        .limit(1);

      if (!existingAlert) {
        await this.db.insert(lowStockAlerts).values({
          storeId: params.storeId,
          productId: params.productId,
          currentQty: prodInv.quantityOnHand,
          reorderLevel: Math.max(params.lowStockThreshold, prodInv.reorderLevel),
          status: 'open',
        });
      }

      this.emitWorkflowEvent(params.storeId, undefined, SOCKET_EVENTS.REORDER_FAILED, {
        workflowId,
        storeId: params.storeId,
        productId: params.productId,
        productName: prodInv.productName,
        reason: 'No active supplier assigned',
        workflowStatus: 'FAILED',
      });

      return {
        triggered: false,
        productId: params.productId,
        productName: prodInv.productName,
        currentQty: prodInv.quantityOnHand,
        reorderQty: 0,
        status: 'MISSING_SUPPLIER',
        workflowStatus: 'FAILED',
        deliveryMode: 'draft_simulation',
      };
    }

    this.emitWorkflowEvent(params.storeId, sp.supplierId, SOCKET_EVENTS.REORDER_SUPPLIER_SELECTED, {
      workflowId,
      storeId: params.storeId,
      productId: prodInv.productId,
      productName: prodInv.productName,
      supplierId: sp.supplierId,
      supplierName: sp.supplierName,
      workflowStatus: 'FINDING_SUPPLIER',
    });

    const reorderQty = Math.max(
      sp.minOrderQty,
      prodInv.targetStockQty - prodInv.quantityOnHand,
      prodInv.reorderQuantity,
      10,
    );

    const trace: ReorderTraceStep[] = [
      {
        step: 'LOW_STOCK_DETECTED',
        label: `${prodInv.productName} dropped to ${prodInv.quantityOnHand} ${prodInv.unit} (threshold < ${params.lowStockThreshold})`,
        timestamp: new Date().toISOString(),
      },
      {
        step: 'SUPPLIER_IDENTIFIED',
        label: `Selected preferred supplier: ${sp.supplierName}`,
        timestamp: new Date().toISOString(),
      },
      {
        step: 'REORDER_TRIGGERED',
        label: `Calculated reorder quantity: ${reorderQty} ${prodInv.unit}`,
        timestamp: new Date().toISOString(),
      },
    ];

    const idemKey = `auto-po-${params.productId}-${randomUUID().slice(0, 8)}`;
    const mcpClient = this.getMcpClient();

    let draftResult: {
      purchaseOrderId: string;
      poNumber: string;
      supplierName: string;
      draftMessage: string;
    };

    if (mcpClient) {
      trace.push({
        step: 'SUPPLIER_MCP_INVOKED',
        label: `Preparing replenishment request for ${sp.supplierName}`,
        timestamp: new Date().toISOString(),
      });
      draftResult = await mcpClient.callServerTool('supplier', 'create_purchase_order_draft', {
        storeId: params.storeId,
        supplierId: sp.supplierId,
        items: [{ productId: params.productId, quantity: reorderQty }],
        language: 'english',
        idempotencyKey: idemKey,
        conversationId: params.conversationId,
      });
    } else {
      draftResult = await this.supplierService.createPurchaseOrderDraft({
        storeId: params.storeId,
        supplierId: sp.supplierId,
        items: [{ productId: params.productId, quantity: reorderQty }],
        language: 'english',
        idempotencyKey: idemKey,
      });
    }

    if (!draftResult?.purchaseOrderId || !draftResult?.poNumber) {
      throw new Error('Failed to create purchase order: missing purchaseOrderId or poNumber');
    }

    trace.push({
      step: 'PURCHASE_ORDER_CREATED',
      label: `Created Purchase Order ${draftResult.poNumber}`,
      timestamp: new Date().toISOString(),
    });

    // Stage A: Persist pending PO in AWAITING_DEMO_START with NO supplier negotiation or AI conversation yet
    const initialWorkflowStatus = params.awaitSupplierAgent ? 'SENDING_REQUEST' : 'AWAITING_DEMO_START';

    await this.db
      .update(purchaseOrders)
      .set({
        status: 'AWAITING_SUPPLIER_APPROVAL',
        workflowStatus: initialWorkflowStatus,
        triggerSource: 'auto_low_stock',
        currentStockSnapshot: prodInv.quantityOnHand,
        thresholdSnapshot: params.lowStockThreshold,
        workflowTraceJson: trace,
        aiCommunicationJson: [],
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, draftResult.purchaseOrderId));

    await this.db.insert(auditLogs).values({
      storeId: params.storeId,
      actorType: 'system',
      actorId: 'reorder-automation',
      action: 'AUTO_REORDER_PO_CREATED',
      entityType: 'purchase_order',
      entityId: draftResult.purchaseOrderId,
      metadataJson: {
        poNumber: draftResult.poNumber,
        productId: params.productId,
        reorderQty,
        supplierName: sp.supplierName,
        workflowStatus: initialWorkflowStatus,
      },
    });

    const createdBasePayload = {
      workflowId,
      storeId: params.storeId,
      purchaseOrderId: draftResult.purchaseOrderId,
      poNumber: draftResult.poNumber,
      productId: params.productId,
      productName: prodInv.productName,
      sku: prodInv.sku,
      unit: prodInv.unit,
      currentQty: prodInv.quantityOnHand,
      threshold: params.lowStockThreshold,
      requestedQuantity: reorderQty,
      reorderQty,
      approvedQuantity: null as number | null,
      unfulfilledQuantity: null as number | null,
      supplierId: sp.supplierId,
      supplierName: sp.supplierName,
      status: 'AWAITING_SUPPLIER_APPROVAL',
      workflowStatus: initialWorkflowStatus,
    };

    this.emitWorkflowEvent(params.storeId, sp.supplierId, SOCKET_EVENTS.REORDER_CREATED, {
      ...createdBasePayload,
      eventType: SOCKET_EVENTS.REORDER_CREATED,
    });

    this.emitWorkflowEvent(params.storeId, sp.supplierId, SOCKET_EVENTS.REORDER_WORKFLOW_UPDATED, {
      ...createdBasePayload,
      eventType: SOCKET_EVENTS.REORDER_WORKFLOW_UPDATED,
    });

    // Only run supplier negotiation immediately when explicitly requested (e.g. direct live-demo helper)
    if (this.supplierAgent && params.awaitSupplierAgent) {
      return this.runAutonomousSupplierNegotiation({
        storeId: params.storeId,
        purchaseOrderId: draftResult.purchaseOrderId,
        poNumber: draftResult.poNumber,
        productId: prodInv.productId,
        productName: prodInv.productName,
        sku: prodInv.sku,
        unit: prodInv.unit,
        currentQty: prodInv.quantityOnHand,
        supplierId: sp.supplierId,
        autoReceiveOnApproval: params.autoReceiveOnApproval,
        existingTrace: trace,
        initialMessages: [],
      });
    }

    return {
      triggered: true,
      purchaseOrderId: draftResult.purchaseOrderId,
      poNumber: draftResult.poNumber,
      supplierId: sp.supplierId,
      supplierName: sp.supplierName,
      productId: params.productId,
      productName: prodInv.productName,
      currentQty: prodInv.quantityOnHand,
      reorderQty,
      status: 'AWAITING_SUPPLIER_APPROVAL',
      workflowStatus: initialWorkflowStatus,
      deliveryMode: 'draft_simulation',
      communication: [],
    };
  }

  private async runAutonomousSupplierNegotiation(params: {
    storeId: string;
    purchaseOrderId: string;
    poNumber: string;
    productId: string;
    productName: string;
    sku: string;
    unit: string;
    currentQty: number;
    supplierId: string;
    autoReceiveOnApproval: boolean;
    existingTrace: ReorderTraceStep[];
    initialMessages?: AiCommunicationMessage[];
    skipGemini?: boolean;
  }): Promise<AutomatedReorderResult> {
    const trace = [...params.existingTrace];
    const [existingPo] = await this.db
      .select()
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, params.purchaseOrderId))
      .limit(1);

    const communication: AiCommunicationMessage[] =
      params.initialMessages ??
      (Array.isArray(existingPo?.aiCommunicationJson)
        ? (existingPo.aiCommunicationJson as AiCommunicationMessage[])
        : []);

    const [supplierRow] = await this.db
      .select({ name: suppliers.name })
      .from(suppliers)
      .where(eq(suppliers.id, params.supplierId))
      .limit(1);

    const [poItemRow] = await this.db
      .select({ requestedQuantity: purchaseOrderItems.requestedQuantity })
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.purchaseOrderId, params.purchaseOrderId))
      .limit(1);

    const resolvedSupplierName = supplierRow?.name?.trim() || 'Supplier information unavailable';
    if (!supplierRow?.name?.trim()) {
      this.logger.error(
        {
          storeId: params.storeId,
          purchaseOrderId: params.purchaseOrderId,
          supplierId: params.supplierId,
        },
        'Missing supplier name while running autonomous supplier negotiation',
      );
    }

    const resolvedRequestedQty =
      poItemRow?.requestedQuantity && Number.isFinite(poItemRow.requestedQuantity) && poItemRow.requestedQuantity > 0
        ? poItemRow.requestedQuantity
        : 0;

    const preEvalPayload = {
      storeId: params.storeId,
      purchaseOrderId: params.purchaseOrderId,
      poNumber: params.poNumber,
      productId: params.productId,
      productName: params.productName,
      sku: params.sku,
      unit: params.unit,
      requestedQuantity: resolvedRequestedQty,
      reorderQty: resolvedRequestedQty,
      approvedQuantity: null as number | null,
      unfulfilledQuantity: null as number | null,
      supplierId: params.supplierId,
      supplierName: resolvedSupplierName,
      status: existingPo?.status ?? 'AWAITING_SUPPLIER_APPROVAL',
      workflowStatus: 'SUPPLIER_EVALUATING',
    };

    this.emitWorkflowEvent(
      params.storeId,
      params.supplierId,
      SOCKET_EVENTS.SUPPLIER_REQUEST_RECEIVED,
      {
        ...preEvalPayload,
        eventType: SOCKET_EVENTS.SUPPLIER_REQUEST_RECEIVED,
      },
    );

    const checkingMsg: AiCommunicationMessage = {
      id: randomUUID(),
      senderRole: 'supplier_agent',
      senderName: `AI Supplier Agent – ${resolvedSupplierName}`,
      stage: 'CHECKING_AVAILABILITY',
      content: `Hello! I've received your replenishment request (${params.poNumber}). Checking our current warehouse inventory and fulfilment capacity now.`,
      timestamp: new Date().toISOString(),
      purchaseOrderId: params.purchaseOrderId,
      poNumber: params.poNumber,
    };
    communication.push(checkingMsg);

    await this.db
      .update(purchaseOrders)
      .set({
        workflowStatus: 'SUPPLIER_EVALUATING',
        aiCommunicationJson: communication,
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, params.purchaseOrderId));

    this.emitWorkflowEvent(
      params.storeId,
      params.supplierId,
      SOCKET_EVENTS.SUPPLIER_EVALUATION_STARTED,
      {
        ...preEvalPayload,
        eventType: SOCKET_EVENTS.SUPPLIER_EVALUATION_STARTED,
        message: checkingMsg,
      },
    );

    trace.push({
      step: 'SUPPLIER_EVALUATING',
      label: 'AI Supplier Agent checking warehouse availability & capacity',
      timestamp: new Date().toISOString(),
    });

    const { decision, supplierName, approvalReason, message: supplierMsg } =
      await this.supplierAgent!.evaluatePurchaseOrder({
        storeId: params.storeId,
        purchaseOrderId: params.purchaseOrderId,
        skipGemini: params.skipGemini,
      });

    communication.push(supplierMsg);
    trace.push({
      step: 'SUPPLIER_RESPONDED',
      label: `${supplierName}: ${decision.approvalStatus} (${decision.approvedQuantity}/${decision.requestedQuantity} ${decision.unit})`,
      timestamp: new Date().toISOString(),
    });

    const postEvalBase = {
      storeId: params.storeId,
      purchaseOrderId: params.purchaseOrderId,
      poNumber: params.poNumber,
      productId: params.productId,
      productName: params.productName,
      sku: params.sku,
      unit: params.unit,
      requestedQuantity: decision.requestedQuantity,
      reorderQty: decision.requestedQuantity,
      approvedQuantity: decision.approvedQuantity,
      unfulfilledQuantity: Math.max(0, decision.requestedQuantity - decision.approvedQuantity),
      supplierId: params.supplierId,
      supplierName: supplierName || resolvedSupplierName,
      approvalStatus: decision.approvalStatus,
      approvalReason,
    };

    this.emitWorkflowEvent(
      params.storeId,
      params.supplierId,
      SOCKET_EVENTS.SUPPLIER_RESPONSE_SENT,
      {
        ...postEvalBase,
        status: existingPo?.status ?? 'AWAITING_SUPPLIER_APPROVAL',
        workflowStatus: 'SUPPLIER_RESPONDED',
        eventType: SOCKET_EVENTS.SUPPLIER_RESPONSE_SENT,
        decision,
        message: supplierMsg,
      },
    );

    this.emitWorkflowEvent(
      params.storeId,
      params.supplierId,
      SOCKET_EVENTS.REORDER_RESPONSE_RECEIVED,
      {
        ...postEvalBase,
        status: existingPo?.status ?? 'AWAITING_SUPPLIER_APPROVAL',
        workflowStatus: 'PROCESSING_APPROVAL',
        eventType: SOCKET_EVENTS.REORDER_RESPONSE_RECEIVED,
        decision,
        message: supplierMsg,
      },
    );

    let finalPoStatus = 'AWAITING_SUPPLIER_APPROVAL';
    let finalWorkflowStatus = 'COMPLETED';
    const rejectedQty = Math.max(0, decision.requestedQuantity - decision.approvedQuantity);

    if (decision.approvalStatus === 'APPROVED' || decision.approvalStatus === 'PARTIALLY_APPROVED') {
      const approvalResult = await this.supplierService.approvePurchaseOrder({
        storeId: params.storeId,
        purchaseOrderId: params.purchaseOrderId,
        supplierId: params.supplierId,
        actorId: 'ai-supplier-agent',
        items: [
          {
            productId: decision.productId,
            requestedQuantity: decision.requestedQuantity,
            approvedQuantity: decision.approvedQuantity,
            unit: decision.unit,
            status:
              decision.approvalStatus === 'APPROVED' ? 'APPROVED' : 'PARTIALLY_APPROVED',
            note: decision.explanation,
          },
        ],
      });

      finalPoStatus = approvalResult.purchaseOrder.status;

      // Deduct supplier's available stock deterministically
      await this.db
        .update(supplierProducts)
        .set({
          availableQuantity: sql`GREATEST(0, ${supplierProducts.availableQuantity} - ${decision.approvedQuantity})`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(supplierProducts.storeId, params.storeId),
            eq(supplierProducts.supplierId, params.supplierId),
            eq(supplierProducts.productId, decision.productId),
          ),
        );

      const storeAckMsg: AiCommunicationMessage = {
        id: randomUUID(),
        senderRole: 'store_agent',
        senderName: 'AI Store Agent',
        stage:
          decision.approvalStatus === 'APPROVED'
            ? 'APPROVAL_PROCESSED'
            : 'PARTIAL_APPROVAL_ACCEPTED',
        content: params.autoReceiveOnApproval
          ? `${decision.approvalStatus === 'APPROVED' ? 'Full' : 'Partial'} approval (${decision.approvedQuantity} ${decision.unit}) confirmed. Goods receipt recorded and store inventory updated.`
          : `${decision.approvalStatus === 'APPROVED' ? 'Full' : 'Partial'} approval (${decision.approvedQuantity} ${decision.unit}) confirmed. Purchase Order is awaiting physical goods receipt.`,
        timestamp: new Date().toISOString(),
        purchaseOrderId: params.purchaseOrderId,
        poNumber: params.poNumber,
        metadata: {
          finalPoStatus,
          approvedQuantity: decision.approvedQuantity,
          rejectedQuantity: rejectedQty,
          autoReceived: params.autoReceiveOnApproval,
        },
      };

      communication.push(storeAckMsg);
      trace.push({
        step: params.autoReceiveOnApproval ? 'RECEIVING_GOODS' : 'PROCESSING_APPROVAL',
        label: params.autoReceiveOnApproval
          ? `Goods receipt recorded (+${decision.approvedQuantity} ${decision.unit})`
          : `PO marked ${finalPoStatus} (awaiting manual goods receipt)`,
        timestamp: new Date().toISOString(),
      });
      trace.push({
        step: 'COMPLETED',
        label: `Reorder workflow completed (${finalPoStatus})`,
        timestamp: new Date().toISOString(),
      });

      if (params.autoReceiveOnApproval) {
        this.emitWorkflowEvent(
          params.storeId,
          params.supplierId,
          SOCKET_EVENTS.INVENTORY_RECEIPT_CREATED,
          {
            storeId: params.storeId,
            purchaseOrderId: params.purchaseOrderId,
            poNumber: params.poNumber,
            productId: decision.productId,
            approvedQuantity: decision.approvedQuantity,
            workflowStatus: 'INVENTORY_UPDATED',
          },
        );
      }
    } else {
      await this.supplierService.rejectPurchaseOrder({
        storeId: params.storeId,
        purchaseOrderId: params.purchaseOrderId,
        actorId: 'ai-supplier-agent',
        reason: decision.explanation,
      });
      finalPoStatus = 'REJECTED';

      const storeRejectMsg: AiCommunicationMessage = {
        id: randomUUID(),
        senderRole: 'store_agent',
        senderName: 'AI Store Agent',
        stage: 'REORDER_REJECTED',
        content: `Supplier ${supplierName} rejected ${params.poNumber}: ${decision.explanation}. Store owner has been notified for manual supplier review.`,
        timestamp: new Date().toISOString(),
        purchaseOrderId: params.purchaseOrderId,
        poNumber: params.poNumber,
      };
      communication.push(storeRejectMsg);
      trace.push({
        step: 'COMPLETED',
        label: `Supplier rejected PO (${decision.explanation})`,
        timestamp: new Date().toISOString(),
      });
    }

    await this.db
      .update(purchaseOrders)
      .set({
        approvalStatus: decision.approvalStatus,
        approvalReason,
        approvedQuantity: decision.approvedQuantity,
        rejectedQuantity: rejectedQty,
        workflowStatus: finalWorkflowStatus,
        workflowTraceJson: trace,
        aiCommunicationJson: communication,
        updatedAt: new Date(),
      })
      .where(eq(purchaseOrders.id, params.purchaseOrderId));

    await this.db.insert(outboxEvents).values({
      storeId: params.storeId,
      eventType: 'REORDER_COMPLETED',
      payloadJson: {
        purchaseOrderId: params.purchaseOrderId,
        poNumber: params.poNumber,
        productName: params.productName,
        supplierName,
        status: finalPoStatus,
        approvedQuantity: decision.approvedQuantity,
        rejectedQuantity: rejectedQty,
      },
      status: 'published',
      publishedAt: new Date(),
    });

    this.emitWorkflowEvent(
      params.storeId,
      params.supplierId,
      SOCKET_EVENTS.PURCHASE_ORDER_STATUS_UPDATED,
      {
        ...postEvalBase,
        status: finalPoStatus,
        rejectedQuantity: rejectedQty,
        workflowStatus: finalWorkflowStatus,
        eventType: SOCKET_EVENTS.PURCHASE_ORDER_STATUS_UPDATED,
      },
    );

    this.emitWorkflowEvent(params.storeId, params.supplierId, SOCKET_EVENTS.REORDER_COMPLETED, {
      ...postEvalBase,
      status: finalPoStatus,
      rejectedQuantity: rejectedQty,
      communication,
      workflowTrace: trace,
      workflowStatus: finalWorkflowStatus,
      eventType: SOCKET_EVENTS.REORDER_COMPLETED,
    });

    this.emitWorkflowEvent(params.storeId, params.supplierId, SOCKET_EVENTS.REORDER_WORKFLOW_UPDATED, {
      ...postEvalBase,
      status: finalPoStatus,
      rejectedQuantity: rejectedQty,
      workflowStatus: finalWorkflowStatus,
      eventType: SOCKET_EVENTS.REORDER_WORKFLOW_UPDATED,
    });

    return {
      triggered: true,
      purchaseOrderId: params.purchaseOrderId,
      poNumber: params.poNumber,
      supplierId: params.supplierId,
      supplierName,
      productId: params.productId,
      productName: params.productName,
      currentQty: params.currentQty,
      reorderQty: decision.requestedQuantity,
      approvedQty: decision.approvedQuantity,
      status: finalPoStatus,
      workflowStatus: finalWorkflowStatus,
      deliveryMode: 'draft_simulation',
      communication,
    };
  }
}
