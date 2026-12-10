import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { createDatabase, type DatabaseConnection } from '@dukaanmitra/database';
import { loadEnv, type AppEnv } from './config/env.js';
import { AppError } from './lib/errors.js';
import { SocketService } from './realtime/socket.js';
import { InventoryService } from './services/inventory.service.js';
import { BillingService } from './services/billing.service.js';
import { CustomerService } from './services/customer.service.js';
import { SupplierService } from './services/supplier.service.js';
import { AnalyticsService } from './services/analytics.service.js';
import { ProductImageService } from './services/image.service.js';
import { ReorderAutomationService } from './services/reorder-automation.service.js';
import { CartService } from './services/cart.service.js';
import { BatchService } from './services/batch.service.js';
import { PromotionService } from './services/promotion.service.js';
import { McpObservabilityService } from './mcp/observability.js';
import { createInventoryMcpServer } from './mcp/servers/inventory.mcp.js';
import { createBillingMcpServer } from './mcp/servers/billing.mcp.js';
import { createCustomersMcpServer } from './mcp/servers/customers.mcp.js';
import { createSuppliersMcpServer } from './mcp/servers/suppliers.mcp.js';
import { mountMcpServerRoute } from './mcp/fastify-mount.js';
import { McpClientManager } from './mcp/client/manager.js';
import { MithuAgent } from './agent/mithu.agent.js';
import { SupplierAgent } from './agent/supplier.agent.js';
import { healthRoutes } from './routes/health.js';
import { authRoutes } from './routes/auth.js';
import { storeRoutes } from './routes/store.js';
import { activityRoutes } from './routes/activity.js';
import { chatRoutes } from './routes/chat.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { inventoryRoutes } from './routes/inventory.js';
import { orderRoutes } from './routes/orders.js';
import { customerRoutes } from './routes/customers.js';
import { supplierRoutes } from './routes/suppliers.js';
import { demoRoutes } from './routes/demo.js';
import { sellersRoutes } from './routes/sellers.js';
import { cartRoutes } from './routes/cart.js';
import { promotionRoutes } from './routes/promotions.js';

declare module 'fastify' {
  interface FastifyInstance {
    env: AppEnv;
    dbConn: DatabaseConnection;
    socketService: SocketService;
    mcpObservability: McpObservabilityService;
    mcpClientManager?: McpClientManager;
    mithuAgent: MithuAgent;
    services: {
      inventory: InventoryService;
      billing: BillingService;
      customer: CustomerService;
      supplier: SupplierService;
      analytics: AnalyticsService;
      images: ProductImageService;
      reorderAutomation: ReorderAutomationService;
      cart: CartService;
      batch: BatchService;
      promotion: PromotionService;
    };
  }
}

export interface BuildAppOptions {
  env?: AppEnv;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const env = options.env ?? loadEnv();

  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
    },
  });

  const dbConn = createDatabase(env.DATABASE_URL);
  const corsOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim());

  app.decorate('env', env);
  app.decorate('dbConn', dbConn);

  await app.register(cookie);
  await app.register(cors, {
    origin: corsOrigins,
    credentials: true,
  });

  const socketService = new SocketService(app.server, corsOrigins, app.log, env.SESSION_SECRET);
  app.decorate('socketService', socketService);

  const batchService = new BatchService(dbConn.db);
  const promotionService = new PromotionService(dbConn.db);
  const inventoryService = new InventoryService(dbConn.db, socketService);
  const billingService = new BillingService(
    dbConn.db,
    socketService,
    batchService,
    promotionService,
  );
  const customerService = new CustomerService(dbConn.db, socketService);
  const supplierService = new SupplierService(dbConn.db, socketService);
  supplierService.setInventoryService(inventoryService);
  const cartService = new CartService(dbConn.db, socketService, promotionService);
  const analyticsService = new AnalyticsService(dbConn.db, env.GEMINI_MODEL, env.GEMINI_API_KEY);
  const imageService = new ProductImageService(dbConn.db, app.log, {
    pexelsApiKey: env.PEXELS_API_KEY,
    unsplashAccessKey: env.UNSPLASH_ACCESS_KEY,
  });
  const reorderAutomationService = new ReorderAutomationService(
    dbConn.db,
    socketService,
    app.log,
    supplierService,
    () => app.mcpClientManager,
    {
      whatsappToken: env.WHATSAPP_CLOUD_API_TOKEN,
      whatsappPhoneId: env.WHATSAPP_PHONE_NUMBER_ID,
    },
  );

  const supplierAgent = new SupplierAgent(
    dbConn.db,
    app.log,
    env.GEMINI_MODEL,
    env.GEMINI_API_KEY,
    env.SUPPLIER_PARTIAL_APPROVAL_RATE,
  );
  reorderAutomationService.setSupplierAgent(supplierAgent);

  billingService.setOnLowStockHook((params) =>
    reorderAutomationService.processLowStockProducts(params),
  );
  inventoryService.setOnLowStockHook((params) =>
    reorderAutomationService.processLowStockProducts(params),
  );

  app.decorate('services', {
    inventory: inventoryService,
    billing: billingService,
    customer: customerService,
    supplier: supplierService,
    analytics: analyticsService,
    images: imageService,
    reorderAutomation: reorderAutomationService,
    cart: cartService,
    batch: batchService,
    promotion: promotionService,
  });

  const mcpObservability = new McpObservabilityService(dbConn.db, socketService, app.log);
  app.decorate('mcpObservability', mcpObservability);

  const mithuAgent = new MithuAgent(
    dbConn.db,
    socketService,
    app.log,
    env.GEMINI_MODEL,
    env.GEMINI_API_KEY,
    () => app.mcpClientManager,
    cartService,
  );
  app.decorate('mithuAgent', mithuAgent);

  // Mount the 4 isolated MCP servers over Streamable HTTP under the same backend origin
  const internalSecret = env.SESSION_SECRET;
  mountMcpServerRoute(
    app,
    '/mcp/inventory',
    () => createInventoryMcpServer(inventoryService, mcpObservability, promotionService),
    internalSecret,
  );
  mountMcpServerRoute(
    app,
    '/mcp/billing',
    () => createBillingMcpServer(billingService, cartService, mcpObservability),
    internalSecret,
  );
  mountMcpServerRoute(
    app,
    '/mcp/customers',
    () => createCustomersMcpServer(customerService, mcpObservability),
    internalSecret,
  );
  mountMcpServerRoute(
    app,
    '/mcp/suppliers',
    () => createSuppliersMcpServer(supplierService, inventoryService, mcpObservability),
    internalSecret,
  );

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      });
    }

    request.log.error({ err: error }, 'Unhandled server error');
    const message =
      env.NODE_ENV === 'production'
        ? 'Internal server error'
        : error instanceof Error
          ? error.message
          : 'Unknown error';
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    });
  });

  await app.register(
    async (v1) => {
      await v1.register(healthRoutes);
      await v1.register(authRoutes);
      await v1.register(storeRoutes);
      await v1.register(activityRoutes);
      await v1.register(chatRoutes);
      await v1.register(dashboardRoutes);
      await v1.register(inventoryRoutes);
      await v1.register(orderRoutes);
      await v1.register(customerRoutes);
      await v1.register(supplierRoutes);
      await v1.register(demoRoutes);
      await v1.register(sellersRoutes);
      await v1.register(cartRoutes);
      await v1.register(promotionRoutes);
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    if (app.mcpClientManager) {
      await app.mcpClientManager.close();
    }
    await socketService.close();
    await dbConn.close();
  });

  return app;
}
