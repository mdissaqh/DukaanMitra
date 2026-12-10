import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { InventoryService } from '../../services/inventory.service.js';
import type { PromotionService } from '../../services/promotion.service.js';
import type { McpObservabilityService } from '../observability.js';
import { mcpErrorResult, mcpJsonResult } from './helpers.js';

export function createInventoryMcpServer(
  inventoryService: InventoryService,
  observability: McpObservabilityService,
  promotionService?: PromotionService,
): McpServer {
  const server = new McpServer({
    name: 'dukaanmitra-inventory-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_products',
    {
      description:
        'Search store products by English name, Hindi/Hinglish aliases, brand, SKU, or casual spelling.',
      inputSchema: {
        storeId: z.string().uuid().describe('Store UUID'),
        query: z.string().describe('Product name, Hindi/Hinglish alias, or brand'),
        limit: z.number().int().min(1).max(50).optional().describe('Max results (default 10)'),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const products = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'search_products',
            inputSummary: { query: args.query, limit: args.limit },
          },
          (res) => ({ count: res.length }),
          () => inventoryService.searchProducts(args),
        );
        if (promotionService && products.length > 0) {
          const evalRes = await promotionService.evaluateCartPromotions({
            storeId: args.storeId,
            items: [],
          });
          const nearMap = new Map(evalRes.nearExpiryOffers.map((o) => [o.productId, o]));
          const slowMap = new Map(evalRes.slowMovingOffers.map((o) => [o.productId, o]));
          const enriched = products.map((p) => {
            const near = nearMap.get(p.productId);
            const slow = slowMap.get(p.productId);
            const offer = near ?? slow ?? null;
            return {
              ...p,
              activePromoType: offer?.promotionType ?? null,
              activePromoPricePaise: offer?.promoPricePaise ?? null,
              promoSavingsPaise: offer?.savingsPaise ?? 0,
              promoMinCartPaise: offer?.minCartSubtotalPaise ?? 0,
              nearestExpiryDate: near?.expiryDate ?? null,
            };
          });
          return mcpJsonResult({ products: enriched });
        }
        return mcpJsonResult({ products });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_product_details',
    {
      description: 'Retrieve full product details, pricing, GST rate, aliases, and stock levels.',
      inputSchema: {
        storeId: z.string().uuid(),
        productId: z.string().uuid().optional(),
        sku: z.string().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const product = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'get_product_details',
            inputSummary: { productId: args.productId, sku: args.sku },
          },
          (res) => ({ sku: res.sku, stock: res.quantityOnHand }),
          () => inventoryService.getProductDetails(args),
        );
        return mcpJsonResult({ product });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'check_stock',
    {
      description:
        'Check real-time stock availability for requested product quantities (available, partially_available, or unavailable).',
      inputSchema: {
        storeId: z.string().uuid(),
        items: z.array(
          z.object({
            productId: z.string().uuid(),
            requestedQty: z.number().int().positive(),
          }),
        ),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const items = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'check_stock',
            inputSummary: { itemCount: args.items.length },
          },
          (res) => ({ checked: res.length }),
          () => inventoryService.checkStock(args),
        );
        return mcpJsonResult({ items });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'list_low_stock_products',
    {
      description: 'List all active products in the store at or below their reorder level.',
      inputSchema: {
        storeId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const items = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'list_low_stock_products',
            inputSummary: { storeId: args.storeId },
          },
          (res) => ({ lowStockCount: res.length }),
          () => inventoryService.listLowStockProducts(args),
        );
        return mcpJsonResult({ items });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'find_substitutes',
    {
      description:
        'Find ranked in-stock substitute products for an unavailable item, considering configured substitutes, category, pack size, price difference, and customer preferences.',
      inputSchema: {
        storeId: z.string().uuid(),
        productId: z.string().uuid(),
        requestedQty: z.number().int().positive().optional(),
        customerId: z.string().uuid().optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const result = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'find_substitutes',
            inputSummary: { productId: args.productId, requestedQty: args.requestedQty },
          },
          (res) => ({ substituteCount: res.substitutes.length }),
          () => inventoryService.findSubstitutes(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'adjust_inventory',
    {
      description:
        'Authorized staff stock adjustment with mandatory reason, movement ledger entry, and audit trail.',
      inputSchema: {
        storeId: z.string().uuid(),
        productId: z.string().uuid(),
        deltaQuantity: z.number().int().refine((n) => n !== 0, 'Must be non-zero'),
        reason: z.string().min(2),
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
            server: 'inventory',
            toolName: 'adjust_inventory',
            inputSummary: { productId: args.productId, deltaQuantity: args.deltaQuantity },
          },
          (res) => ({ newQty: res.newQty }),
          () => inventoryService.adjustInventory(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_inventory_summary',
    {
      description: 'Return aggregate inventory metrics (SKUs, units, low stock, out of stock, valuation).',
      inputSchema: {
        storeId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const summary = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'get_inventory_summary',
            inputSummary: { storeId: args.storeId },
          },
          (res) => ({ totalSkus: res.totalSkus }),
          () => inventoryService.getInventorySummary(args),
        );
        return mcpJsonResult({ summary });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_inventory_by_product_id',
    {
      description: 'Retrieve exact inventory stock and product details by productId.',
      inputSchema: {
        storeId: z.string().uuid(),
        productId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const product = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'get_inventory_by_product_id',
            inputSummary: { productId: args.productId },
          },
          (res) => ({ stock: res.quantityOnHand }),
          () => inventoryService.getProductDetails({ storeId: args.storeId, productId: args.productId }),
        );
        return mcpJsonResult({ product });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'receive_purchase_order_items',
    {
      description:
        'Atomically receive approved purchase order items and increment PostgreSQL inventory by productId.',
      inputSchema: {
        storeId: z.string().uuid(),
        purchaseOrderId: z.string().uuid(),
        items: z
          .array(z.object({ productId: z.string().uuid(), receivedQuantity: z.number().int().min(0) }))
          .optional(),
        actorId: z.string().min(1),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const receipt = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'receive_purchase_order_items',
            inputSummary: { purchaseOrderId: args.purchaseOrderId },
          },
          (res) => ({ poNumber: res.poNumber, count: res.receivedItems.length }),
          () => inventoryService.receivePurchaseOrderItems(args),
        );
        return mcpJsonResult(receipt);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_inventory_movements',
    {
      description: 'Retrieve recent inventory movement ledger entries for the store or a specific product.',
      inputSchema: {
        storeId: z.string().uuid(),
        productId: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const movements = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'inventory',
            toolName: 'get_inventory_movements',
            inputSummary: { productId: args.productId },
          },
          (res) => ({ count: res.length }),
          () => inventoryService.getInventoryMovements(args),
        );
        return mcpJsonResult({ movements });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  return server;
}
