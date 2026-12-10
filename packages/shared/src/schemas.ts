import { z } from 'zod';

export const MITHU_MODES = ['charming', 'friendly', 'professional'] as const;
export type MithuMode = (typeof MITHU_MODES)[number];
export const mithuModeSchema = z.enum(MITHU_MODES);

export const USER_ROLES = ['owner', 'manager', 'staff'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const DEFAULT_LOW_STOCK_THRESHOLD = 10;

export const storeSettingsUpdateSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  ownerName: z.string().min(2).max(120).optional(),
  phone: z.string().min(8).max(20).optional(),
  address: z.string().max(300).optional(),
  gstin: z.string().max(20).optional(),
  mithuMode: mithuModeSchema.optional(),
  reorderAutomationMode: z.enum(['auto_create_po', 'require_approval', 'auto_send']).optional(),
  autoReceiveOnApproval: z.boolean().optional(),
  lowStockThreshold: z.number().int().min(1).max(100).optional(),
  defaultTaxRateBps: z.number().int().min(0).max(2800).optional(),
  defaultDiscountBps: z.number().int().min(0).max(5000).optional(),
  nearExpiryOffersEnabled: z.boolean().optional(),
  nearExpiryWindowDays: z.number().int().min(1).max(90).optional(),
  nearExpiryMinCartPaise: z.number().int().min(0).max(1000000).optional(),
  nearExpiryDefaultDiscountPct: z.number().int().min(1).max(90).optional(),
  slowMovingOffersEnabled: z.boolean().optional(),
  slowMovingWindowDays: z.number().int().min(1).max(365).optional(),
  slowMovingMaxUnitsSold: z.number().int().min(0).max(1000).optional(),
  slowMovingMinStock: z.number().int().min(1).max(10000).optional(),
  slowMovingDefaultDiscountPct: z.number().int().min(1).max(90).optional(),
});

export type StoreSettingsUpdateInput = z.infer<typeof storeSettingsUpdateSchema>;

export const CART_OPERATIONS = [
  'ADD_ITEM',
  'SET_QUANTITY',
  'REMOVE_ITEM',
  'INCREMENT_QUANTITY',
  'DECREMENT_QUANTITY',
] as const;

export type CartOperation = (typeof CART_OPERATIONS)[number];

export const cartMutateSchema = z.object({
  operation: z.enum(CART_OPERATIONS),
  productId: z.string().uuid(),
  quantity: z.number().int().min(0).default(1),
  wasSubstitutedFromId: z.string().uuid().optional(),
});

export const supplierBatchSchema = z.object({
  batchNumber: z.string().max(60).optional(),
  quantity: z.number().int().positive(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional(),
});

export const supplierApprovalSchema = z.object({
  supplierId: z.string().uuid(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        requestedQuantity: z.number().int().positive(),
        approvedQuantity: z.number().int().min(0),
        unit: z.string().min(1),
        status: z.enum(['APPROVED', 'PARTIALLY_APPROVED', 'UNAVAILABLE']),
        note: z.string().max(300).optional(),
        batches: z.array(supplierBatchSchema).optional(),
      }),
    )
    .min(1),
});

export const receivePurchaseOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        receivedQuantity: z.number().int().min(0),
        batches: z.array(supplierBatchSchema).optional(),
      }),
    )
    .optional(),
});

export const supplierAgentDecisionSchema = z.object({
  supplierId: z.string().uuid(),
  purchaseOrderId: z.string().uuid(),
  productId: z.string().uuid(),
  sku: z.string().min(1),
  requestedQuantity: z.number().int().positive(),
  approvedQuantity: z.number().int().min(0),
  unit: z.string().min(1),
  unitPricePaise: z.number().int().min(0),
  approvalStatus: z.enum(['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED']),
  estimatedDispatch: z.string().max(120).optional(),
  explanation: z.string().min(1).max(600),
});

export type SupplierAgentDecision = z.infer<typeof supplierAgentDecisionSchema>;

export interface AiCommunicationMessage {
  id: string;
  senderRole: 'store_agent' | 'supplier_agent' | 'system';
  senderName: string;
  stage: string;
  content: string;
  timestamp: string;
  purchaseOrderId?: string;
  poNumber?: string;
  metadata?: Record<string, unknown>;
}
