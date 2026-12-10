import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CART_OPERATIONS } from '@dukaanmitra/shared';
import type { BillingService } from '../../services/billing.service.js';
import type { CartService } from '../../services/cart.service.js';
import type { McpObservabilityService } from '../observability.js';
import { mcpErrorResult, mcpJsonResult } from './helpers.js';

const billItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().positive(),
  wasSubstitutedFromId: z.string().uuid().optional(),
});

export function createBillingMcpServer(
  billingService: BillingService,
  cartService: CartService,
  observability: McpObservabilityService,
): McpServer {
  const server = new McpServer({
    name: 'dukaanmitra-billing-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'calculate_bill_preview',
    {
      description:
        'Deterministically calculate an itemized bill preview (subtotal, GST, discount, total in paise) from PostgreSQL prices.',
      inputSchema: {
        storeId: z.string().uuid(),
        items: z.array(billItemSchema).min(1),
        discountPaise: z.number().int().min(0).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const preview = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'calculate_bill_preview',
            inputSummary: { itemCount: args.items.length },
          },
          (res) => ({ totalPaise: res.totalPaise }),
          () => billingService.calculateBillPreview(args),
        );
        return mcpJsonResult(preview);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'create_draft_order',
    {
      description:
        'Create a draft order with deterministic totals without deducting inventory. Use before customer confirmation.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid().optional(),
        conversationId: z.string().uuid().optional(),
        items: z.array(billItemSchema).min(1),
        discountPaise: z.number().int().min(0).optional(),
        idempotencyKey: z.string().min(1).optional(),
      },
    },
    async (args) => {
      try {
        const draft = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'create_draft_order',
            inputSummary: { itemCount: args.items.length, customerId: args.customerId },
          },
          (res) => ({ orderNumber: res.orderNumber, totalPaise: res.totalPaise }),
          () => billingService.createDraftOrder(args),
        );
        return mcpJsonResult(draft);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'finalize_checkout',
    {
      description:
        'Atomically confirm an order, lock and deduct inventory, create the bill, update customer history, and write audit/outbox records. Requires customerConfirmed=true and idempotencyKey.',
      inputSchema: {
        storeId: z.string().uuid(),
        orderId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
        conversationId: z.string().uuid().optional(),
        items: z.array(billItemSchema).optional(),
        discountPaise: z.number().int().min(0).optional(),
        paymentMethod: z.enum(['cash', 'upi', 'udhaar']).optional(),
        customerConfirmed: z.boolean(),
        idempotencyKey: z.string().min(1),
        actorId: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const checkout = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'finalize_checkout',
            inputSummary: { orderId: args.orderId, customerConfirmed: args.customerConfirmed },
          },
          (res) => ({ billNumber: res.billNumber, totalPaise: res.totalPaise }),
          () => billingService.finalizeCheckout(args),
        );
        return mcpJsonResult(checkout);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_bill',
    {
      description: 'Retrieve an existing bill and its line items by billId, billNumber, or orderId.',
      inputSchema: {
        storeId: z.string().uuid(),
        billId: z.string().uuid().optional(),
        billNumber: z.string().optional(),
        orderId: z.string().uuid().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const result = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'get_bill',
            inputSummary: { billId: args.billId, billNumber: args.billNumber, orderId: args.orderId },
          },
          (res) => ({ billNumber: res.bill.billNumber }),
          () => billingService.getBill(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_order_details',
    {
      description: 'Retrieve an order and its line items by orderId or orderNumber.',
      inputSchema: {
        storeId: z.string().uuid(),
        orderId: z.string().uuid().optional(),
        orderNumber: z.string().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const result = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'get_order_details',
            inputSummary: { orderId: args.orderId, orderNumber: args.orderNumber },
          },
          (res) => ({ orderNumber: res.order.orderNumber, status: res.order.status }),
          () => billingService.getOrderDetails(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'void_bill',
    {
      description: 'Authorized owner/manager voiding of a bill with mandatory reason and optional stock restoration.',
      inputSchema: {
        storeId: z.string().uuid(),
        billId: z.string().uuid(),
        reason: z.string().min(2),
        restoreStock: z.boolean().default(true),
        actorId: z.string().min(1),
        actorRole: z.enum(['owner', 'manager', 'staff']),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const result = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'void_bill',
            inputSummary: { billId: args.billId, restoreStock: args.restoreStock },
          },
          (res) => ({ status: res.status }),
          () => billingService.voidBill(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_cart',
    {
      description: 'Read the active customer draft cart for the current conversation.',
      inputSchema: {
        storeId: z.string().uuid(),
        conversationId: z.string().uuid(),
      },
    },
    async (args) => {
      try {
        const cart = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'get_cart',
            inputSummary: { conversationId: args.conversationId },
          },
          (res) => ({ itemCount: res.items.length, totalPaise: res.totalPaise }),
          () => cartService.getCart(args),
        );
        return mcpJsonResult({ cart });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'update_cart_item',
    {
      description:
        'Mutate the shared draft cart without deducting stock. Use ADD_ITEM for natural additions ("add 3 more"), SET_QUANTITY for explicit total corrections ("make it 3 in total"), REMOVE_ITEM to remove.',
      inputSchema: {
        storeId: z.string().uuid(),
        conversationId: z.string().uuid(),
        operation: z.enum(CART_OPERATIONS),
        productId: z.string().uuid(),
        quantity: z.number().int().min(0).default(1),
        wasSubstitutedFromId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const cart = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'billing',
            toolName: 'update_cart_item',
            inputSummary: {
              operation: args.operation,
              productId: args.productId,
              quantity: args.quantity,
            },
          },
          (res) => ({ itemCount: res.items.length, totalPaise: res.totalPaise }),
          () => cartService.mutateCart(args),
        );
        return mcpJsonResult({ cart });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  return server;
}
