import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { SupplierService } from '../../services/supplier.service.js';
import type { InventoryService } from '../../services/inventory.service.js';
import type { McpObservabilityService } from '../observability.js';
import { mcpErrorResult, mcpJsonResult } from './helpers.js';

export function createSuppliersMcpServer(
  supplierService: SupplierService,
  inventoryService: InventoryService,
  observability: McpObservabilityService,
): McpServer {
  const server = new McpServer({
    name: 'dukaanmitra-suppliers-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'list_suppliers',
    {
      description: 'List all active wholesale suppliers for the store.',
      inputSchema: {
        storeId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const suppliers = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'list_suppliers',
            inputSummary: { storeId: args.storeId },
          },
          (res) => ({ count: res.length }),
          () => supplierService.listSuppliers(args),
        );
        return mcpJsonResult({ suppliers });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_supplier_details',
    {
      description: 'Retrieve supplier contact details and lead time.',
      inputSchema: {
        storeId: z.string().uuid(),
        supplierId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const supplier = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'get_supplier_details',
            inputSummary: { supplierId: args.supplierId },
          },
          (res) => ({ name: res.name }),
          () => supplierService.getSupplierDetails(args),
        );
        return mcpJsonResult({ supplier });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_supplier_products',
    {
      description: 'List products supplied by a specific wholesaler along with cost price and stock.',
      inputSchema: {
        storeId: z.string().uuid(),
        supplierId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const products = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'get_supplier_products',
            inputSummary: { supplierId: args.supplierId },
          },
          (res) => ({ count: res.length }),
          () => supplierService.getSupplierProducts(args),
        );
        return mcpJsonResult({ products });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_supplier_stock_requirements',
    {
      description: 'Identify low-stock items matched to preferred suppliers and suggested reorder quantities.',
      inputSchema: {
        storeId: z.string().uuid(),
        supplierId: z.string().uuid().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const requirements = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'get_supplier_stock_requirements',
            inputSummary: { supplierId: args.supplierId },
          },
          (res) => ({ count: res.length }),
          () => supplierService.getSupplierStockRequirements(args),
        );
        return mcpJsonResult({ requirements });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'draft_reorder_message',
    {
      description:
        'Generate a polite Hinglish or English WhatsApp-ready reorder message draft without sending externally.',
      inputSchema: {
        storeId: z.string().uuid(),
        supplierId: z.string().uuid(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              quantity: z.number().int().positive(),
            }),
          )
          .min(1),
        language: z.enum(['hinglish', 'english']).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const draft = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'draft_reorder_message',
            inputSummary: { supplierId: args.supplierId, itemCount: args.items.length },
          },
          (res) => ({ language: res.language, mode: res.mode }),
          () => supplierService.draftReorderMessage(args),
        );
        return mcpJsonResult(draft);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'create_purchase_order_draft',
    {
      description: 'Persist a purchase order draft and supplier message draft in PostgreSQL.',
      inputSchema: {
        storeId: z.string().uuid(),
        supplierId: z.string().uuid(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              quantity: z.number().int().positive(),
            }),
          )
          .min(1),
        language: z.enum(['hinglish', 'english']).optional(),
        idempotencyKey: z.string().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const po = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'create_purchase_order_draft',
            inputSummary: { supplierId: args.supplierId, itemCount: args.items.length },
          },
          (res) => ({ poNumber: res.poNumber }),
          () => supplierService.createPurchaseOrderDraft(args),
        );
        return mcpJsonResult(po);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_purchase_order',
    {
      description: 'Retrieve a purchase order and its drafted/sent messages.',
      inputSchema: {
        storeId: z.string().uuid(),
        purchaseOrderId: z.string().uuid().optional(),
        poNumber: z.string().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const po = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'get_purchase_order',
            inputSummary: { purchaseOrderId: args.purchaseOrderId, poNumber: args.poNumber },
          },
          (res) => ({ poNumber: res.purchaseOrder.poNumber, status: res.purchaseOrder.status }),
          () => supplierService.getPurchaseOrder(args),
        );
        return mcpJsonResult(po);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'mark_reorder_sent',
    {
      description:
        'Mark a drafted purchase order as sent after explicit user confirmation (uses local simulated/copy adapter).',
      inputSchema: {
        storeId: z.string().uuid(),
        purchaseOrderId: z.string().uuid(),
        confirmedByUser: z.boolean(),
        actorId: z.string().min(1),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const res = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'mark_reorder_sent',
            inputSummary: { purchaseOrderId: args.purchaseOrderId, confirmedByUser: args.confirmedByUser },
          },
          (r) => ({ status: r.status }),
          () => supplierService.markReorderSent(args),
        );
        return mcpJsonResult(res);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'approve_purchase_order',
    {
      description:
        'Record structured supplier approval with exact productId and approved quantities. Auto-receives if enabled.',
      inputSchema: {
        storeId: z.string().uuid(),
        purchaseOrderId: z.string().uuid(),
        supplierId: z.string().uuid(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              requestedQuantity: z.number().int().positive(),
              approvedQuantity: z.number().int().min(0),
              unit: z.string().min(1),
              status: z.enum(['APPROVED', 'PARTIALLY_APPROVED', 'UNAVAILABLE']),
              note: z.string().optional(),
            }),
          )
          .min(1),
        actorId: z.string().default('supplier-portal'),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const res = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'approve_purchase_order',
            inputSummary: { purchaseOrderId: args.purchaseOrderId, itemCount: args.items.length },
          },
          (r) => ({ status: r.purchaseOrder.status }),
          () => supplierService.approvePurchaseOrder(args),
        );
        return mcpJsonResult(res);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'mark_goods_received',
    {
      description: 'Mark approved purchase order goods as received and increment inventory by productId.',
      inputSchema: {
        storeId: z.string().uuid(),
        purchaseOrderId: z.string().uuid(),
        items: z
          .array(z.object({ productId: z.string().uuid(), receivedQuantity: z.number().int().min(0) }))
          .optional(),
        actorId: z.string().default('owner'),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const res = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'mark_goods_received',
            inputSummary: { purchaseOrderId: args.purchaseOrderId },
          },
          (r) => ({ poNumber: r.poNumber, receivedCount: r.receivedItems.length }),
          () => inventoryService.receivePurchaseOrderItems(args),
        );
        return mcpJsonResult(res);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'list_supplier_purchase_orders',
    {
      description: 'List purchase orders for the store, optionally filtered by supplierId and status.',
      inputSchema: {
        storeId: z.string().uuid(),
        supplierId: z.string().uuid().optional(),
        status: z.string().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const purchaseOrders = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'supplier',
            toolName: 'list_supplier_purchase_orders',
            inputSummary: { supplierId: args.supplierId, status: args.status },
          },
          (res) => ({ count: res.length }),
          () => supplierService.listPurchaseOrdersForStore(args),
        );
        return mcpJsonResult({ purchaseOrders });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  return server;
}
