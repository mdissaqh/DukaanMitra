import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CustomerService } from '../../services/customer.service.js';
import type { McpObservabilityService } from '../observability.js';
import { mcpErrorResult, mcpJsonResult } from './helpers.js';

export function createCustomersMcpServer(
  customerService: CustomerService,
  observability: McpObservabilityService,
): McpServer {
  const server = new McpServer({
    name: 'dukaanmitra-customers-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_customers',
    {
      description: 'Search store customers by name, nickname, or phone number.',
      inputSchema: {
        storeId: z.string().uuid(),
        query: z.string(),
        limit: z.number().int().min(1).max(30).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const customers = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'search_customers',
            inputSummary: { query: args.query },
          },
          (res) => ({ count: res.length }),
          () => customerService.searchCustomers(args),
        );
        return mcpJsonResult({ customers });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_customer_profile',
    {
      description: 'Retrieve a customer profile scoped to the store.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const customer = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_customer_profile',
            inputSummary: { customerId: args.customerId },
          },
          (res) => ({ totalOrders: res.totalOrders }),
          () => customerService.getCustomerProfile(args),
        );
        return mcpJsonResult({ customer });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_purchase_history',
    {
      description: 'Retrieve full purchase history with dates, quantities, and prices for a customer.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        limit: z.number().int().min(1).max(50).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const history = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_purchase_history',
            inputSummary: { customerId: args.customerId },
          },
          (res) => ({ count: res.length }),
          () => customerService.getPurchaseHistory(args),
        );
        return mcpJsonResult({ history });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_recent_purchases',
    {
      description: 'Return top frequent and recent items bought by a customer along with live stock.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        limit: z.number().int().min(1).max(20).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const items = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_recent_purchases',
            inputSummary: { customerId: args.customerId },
          },
          (res) => ({ count: res.length }),
          () => customerService.getRecentPurchases(args),
        );
        return mcpJsonResult({ items });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_customer_preferences',
    {
      description: 'Retrieve explicit recorded preferences and usual items for a customer.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const preferences = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_customer_preferences',
            inputSummary: { customerId: args.customerId },
          },
          (res) => ({ count: res.length }),
          () => customerService.getCustomerPreferences(args),
        );
        return mcpJsonResult({ preferences });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'update_customer_preference',
    {
      description: 'Persist an explicit customer preference or usual item in PostgreSQL.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        preferenceType: z.enum(['usual_item', 'brand', 'dietary', 'delivery', 'communication']),
        key: z.string().min(1),
        value: z.string().min(1),
        productId: z.string().uuid().optional(),
        confidence: z.number().min(0).max(1).optional(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const preference = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'update_customer_preference',
            inputSummary: { customerId: args.customerId, key: args.key },
          },
          (res) => ({ preferenceId: res.id }),
          () => customerService.updateCustomerPreference(args),
        );
        return mcpJsonResult({ preference });
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_last_purchased_product',
    {
      description:
        'Resolve vague references like "woh wala biscuit jo pichli baar liya tha" against customer purchase history.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        query: z.string().min(1),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const result = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_last_purchased_product',
            inputSummary: { customerId: args.customerId, query: args.query },
          },
          (res) => ({ found: res.found }),
          () => customerService.getLastPurchasedProduct(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_repeat_order_suggestion',
    {
      description:
        'Retrieve a customer repeat-order suggestion from past confirmed orders (e.g. "Same as last Sunday") or frequent purchases.',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        dayOfWeek: z.string().optional().describe('Optional weekday name like Sunday'),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const result = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_repeat_order_suggestion',
            inputSummary: { customerId: args.customerId, dayOfWeek: args.dayOfWeek },
          },
          (res) => ({ source: res.source, itemCount: res.items.length }),
          () => customerService.getRepeatOrderSuggestion(args),
        );
        return mcpJsonResult(result);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  server.registerTool(
    'get_customer_memory_summary',
    {
      description:
        'Retrieve dynamic customer memory distinguishing recency (last purchased overall & per category) from frequency (most frequent products, favourite brands, favourite categories).',
      inputSchema: {
        storeId: z.string().uuid(),
        customerId: z.string().uuid(),
        conversationId: z.string().uuid().optional(),
      },
    },
    async (args) => {
      try {
        const summary = await observability.track(
          {
            storeId: args.storeId,
            conversationId: args.conversationId,
            server: 'memory',
            toolName: 'get_customer_memory_summary',
            inputSummary: { customerId: args.customerId },
          },
          (res) => ({
            hasLastProduct: Boolean(res.lastPurchasedProduct),
            frequentCount: res.frequentProducts.length,
          }),
          () => customerService.getCustomerMemorySummary(args),
        );
        return mcpJsonResult(summary);
      } catch (err) {
        return mcpErrorResult(err);
      }
    },
  );

  return server;
}
