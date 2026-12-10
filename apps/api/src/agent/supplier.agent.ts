import { randomUUID } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { FastifyBaseLogger } from 'fastify';
import {
  and,
  eq,
  products,
  purchaseOrderItems,
  purchaseOrders,
  supplierProducts,
  suppliers,
  type Database,
} from '@dukaanmitra/database';
import {
  supplierAgentDecisionSchema,
  type AiCommunicationMessage,
  type SupplierAgentDecision,
} from '@dukaanmitra/shared';

const PARTIAL_APPROVAL_REASONS = [
  (approved: number, requested: number, unit: string) =>
    `Limited warehouse availability. Only ${approved} of ${requested} ${unit} are currently available for immediate dispatch.`,
  (approved: number, requested: number, unit: string) =>
    `Existing orders have reserved part of our inventory. We can fulfil ${approved} ${unit} right away (${requested - approved} ${unit} temporarily unavailable).`,
  (approved: number, requested: number, unit: string) =>
    `Temporary supply shortage at our distribution hub. ${approved} ${unit} allocated for your store in this batch.`,
  (approved: number, _requested: number, unit: string) =>
    `Supplier fulfilment capacity is limited today. We can dispatch ${approved} ${unit} immediately.`,
];

export function computeSupplierDecisionOutcome(params: {
  requestedQuantity: number;
  availableAtSupplier: number;
  unit: string;
  partialApprovalRate?: number;
  decisionRoll?: number;
  quantityRatioRoll?: number;
}): {
  approvalStatus: 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED';
  approvedQuantity: number;
  approvalReason: string;
} {
  const partialRate = params.partialApprovalRate ?? 0.8;
  const roll = params.decisionRoll ?? Math.random();
  const ratioRoll = params.quantityRatioRoll ?? Math.random();

  if (params.availableAtSupplier <= 0) {
    return {
      approvalStatus: 'REJECTED',
      approvedQuantity: 0,
      approvalReason: 'Sorry, this product is currently unavailable from our warehouse.',
    };
  }

  if (params.availableAtSupplier < params.requestedQuantity) {
    const approved = Math.max(1, params.availableAtSupplier);
    return {
      approvalStatus: 'PARTIALLY_APPROVED',
      approvedQuantity: approved,
      approvalReason: `Limited warehouse stock. Only ${approved} ${params.unit} are currently available for dispatch.`,
    };
  }

  if (roll < partialRate && params.requestedQuantity > 1) {
    const ratio = 0.6 + ratioRoll * 0.25; // 60% - 85%
    const rawQty = Math.round(params.requestedQuantity * ratio);
    const approved = Math.max(
      1,
      Math.min(params.requestedQuantity - 1, params.availableAtSupplier, rawQty),
    );
    const reasonIdx = Math.min(
      PARTIAL_APPROVAL_REASONS.length - 1,
      Math.floor(ratioRoll * PARTIAL_APPROVAL_REASONS.length),
    );
    return {
      approvalStatus: 'PARTIALLY_APPROVED',
      approvedQuantity: approved,
      approvalReason: PARTIAL_APPROVAL_REASONS[reasonIdx]!(
        approved,
        params.requestedQuantity,
        params.unit,
      ),
    };
  }

  return {
    approvalStatus: 'APPROVED',
    approvedQuantity: params.requestedQuantity,
    approvalReason: 'All requested units are available. The full order is approved.',
  };
}

export class SupplierAgent {
  private readonly ai: GoogleGenAI;

  constructor(
    private readonly db: Database,
    private readonly logger: FastifyBaseLogger,
    private readonly modelName: string,
    apiKey: string,
    private readonly partialApprovalRate = 0.8,
  ) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  async evaluatePurchaseOrder(params: {
    storeId: string;
    purchaseOrderId: string;
    decisionRoll?: number;
    quantityRatioRoll?: number;
    partialApprovalRateOverride?: number;
    skipGemini?: boolean;
  }): Promise<{
    decision: SupplierAgentDecision;
    supplierName: string;
    approvalReason: string;
    usedFallback: boolean;
    message: AiCommunicationMessage;
  }> {
    const [po] = await this.db
      .select()
      .from(purchaseOrders)
      .where(
        and(eq(purchaseOrders.id, params.purchaseOrderId), eq(purchaseOrders.storeId, params.storeId)),
      )
      .limit(1);

    if (!po) {
      throw new Error(`Purchase order ${params.purchaseOrderId} not found`);
    }

    const [supplier] = await this.db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, po.supplierId), eq(suppliers.storeId, params.storeId)))
      .limit(1);

    if (!supplier) {
      throw new Error(`Supplier ${po.supplierId} not found`);
    }

    const [poItem] = await this.db
      .select()
      .from(purchaseOrderItems)
      .where(
        and(
          eq(purchaseOrderItems.purchaseOrderId, po.id),
          eq(purchaseOrderItems.storeId, params.storeId),
        ),
      )
      .limit(1);

    if (!poItem) {
      throw new Error(`Purchase order ${po.poNumber} has no line items`);
    }

    const [sp] = await this.db
      .select()
      .from(supplierProducts)
      .where(
        and(
          eq(supplierProducts.storeId, params.storeId),
          eq(supplierProducts.supplierId, po.supplierId),
          eq(supplierProducts.productId, poItem.productId),
        ),
      )
      .limit(1);

    const [prod] = await this.db
      .select({ name: products.name, sku: products.sku, unit: products.unit })
      .from(products)
      .where(eq(products.id, poItem.productId))
      .limit(1);

    const requestedQuantity = poItem.requestedQuantity;
    const unitPricePaise = sp?.costPricePaise ?? poItem.unitCostPaise;
    const availableAtSupplier =
      !supplier.isActive || !sp || !sp.isActive
        ? 0
        : Math.min(sp.availableQuantity, sp.maxSupplyQuantity);

    const outcome = computeSupplierDecisionOutcome({
      requestedQuantity,
      availableAtSupplier,
      unit: prod?.unit ?? poItem.unitSnapshot,
      partialApprovalRate: params.partialApprovalRateOverride ?? this.partialApprovalRate,
      decisionRoll: params.decisionRoll,
      quantityRatioRoll: params.quantityRatioRoll,
    });

    const estimatedDispatch =
      outcome.approvalStatus === 'REJECTED'
        ? 'Unavailable'
        : supplier.leadTimeDays <= 1
          ? 'Same-day / within 24 hours'
          : `Within ${supplier.leadTimeDays} days`;

    const deterministicExplanation =
      outcome.approvalStatus === 'APPROVED'
        ? `Order accepted for ${poItem.productNameSnapshot}. ${outcome.approvalReason} Dispatching all ${outcome.approvedQuantity} ${poItem.unitSnapshot} at ₹${(unitPricePaise / 100).toFixed(2)} each.`
        : outcome.approvalStatus === 'PARTIALLY_APPROVED'
          ? `${outcome.approvalReason} We can supply ${outcome.approvedQuantity} of the ${requestedQuantity} ${poItem.unitSnapshot} requested; the remaining ${requestedQuantity - outcome.approvedQuantity} ${poItem.unitSnapshot} cannot be fulfilled in this batch.`
          : `Sorry, ${poItem.productNameSnapshot} is currently out of stock in our warehouse (${supplier.name}), so we cannot fulfill ${po.poNumber} right now.`;

    let explanation = deterministicExplanation;
    let usedFallback = true;
    const allowGemini = !params.skipGemini && process.env.NODE_ENV !== 'test';
    if (allowGemini) {
      try {
        const prompt = `You are the AI Supplier Agent representing "${supplier.name}".
Respond concisely (1-2 natural, professional business sentences) to the store's replenishment request ${po.poNumber}.
FACTS (DO NOT CHANGE ANY NUMBERS OR STATUS):
- Product: ${prod?.name ?? poItem.productNameSnapshot}
- Requested Quantity: ${requestedQuantity} ${poItem.unitSnapshot}
- Decision: ${outcome.approvalStatus}
- Approved Quantity: ${outcome.approvedQuantity} ${poItem.unitSnapshot}
- Reason: ${outcome.approvalReason}
- Estimated Dispatch: ${estimatedDispatch}
Write ONLY the natural supplier message. Do not mention JSON, APIs, or internal IDs.`;

        const resp = await this.ai.models.generateContent({
          model: this.modelName,
          contents: prompt,
          config: { temperature: 0.3 },
        });
        const text = resp.text?.trim();
        if (text && text.length >= 12 && text.length <= 580) {
          explanation = text;
          usedFallback = false;
        }
      } catch (err) {
        this.logger.warn(
          { err, purchaseOrderId: po.id, supplierId: supplier.id },
          'SupplierAgent Gemini explanation fell back to deterministic message (rate-limit/quota safe)',
        );
      }
    }

    const decision = supplierAgentDecisionSchema.parse({
      supplierId: supplier.id,
      purchaseOrderId: po.id,
      productId: poItem.productId,
      sku: prod?.sku ?? poItem.skuSnapshot,
      requestedQuantity,
      approvedQuantity: outcome.approvedQuantity,
      unit: prod?.unit ?? poItem.unitSnapshot,
      unitPricePaise,
      approvalStatus: outcome.approvalStatus,
      estimatedDispatch,
      explanation,
    });

    const message: AiCommunicationMessage = {
      id: randomUUID(),
      senderRole: 'supplier_agent',
      senderName: `AI Supplier Agent – ${supplier.name}`,
      stage:
        outcome.approvalStatus === 'APPROVED'
          ? 'SUPPLIER_APPROVED'
          : outcome.approvalStatus === 'PARTIALLY_APPROVED'
            ? 'SUPPLIER_PARTIALLY_APPROVED'
            : 'SUPPLIER_REJECTED',
      content: decision.explanation,
      timestamp: new Date().toISOString(),
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      metadata: {
        approvalStatus: decision.approvalStatus,
        approvalReason: outcome.approvalReason,
        requestedQuantity: decision.requestedQuantity,
        approvedQuantity: decision.approvedQuantity,
        unfulfilledQuantity: Math.max(0, decision.requestedQuantity - decision.approvedQuantity),
        unitPricePaise: decision.unitPricePaise,
        estimatedDispatch: decision.estimatedDispatch,
        usedFallback,
      },
    };

    return {
      decision,
      supplierName: supplier.name,
      approvalReason: outcome.approvalReason,
      usedFallback,
      message,
    };
  }
}
