import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { receivePurchaseOrderSchema, supplierApprovalSchema } from '@dukaanmitra/shared';
import { ValidationError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const createPoDraftSchema = z.object({
  supplierId: z.string().uuid(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  language: z.enum(['hinglish', 'english']).default('hinglish'),
});

export async function supplierRoutes(app: FastifyInstance): Promise<void> {
  app.get('/suppliers', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { supplierId, status } = (request.query ?? {}) as {
      supplierId?: string;
      status?: string;
    };

    const [supplierList, requirements, poList] = await Promise.all([
      app.services.supplier.listSuppliers({ storeId }),
      app.services.supplier.getSupplierStockRequirements({ storeId, supplierId }),
      app.services.supplier.listPurchaseOrdersForStore({ storeId, supplierId, status }),
    ]);

    request.log.info(
      {
        stage: 'SUPPLIER_PURCHASE_ORDER_FETCHED',
        storeId,
        supplierId: supplierId ?? 'all',
        count: poList.length,
      },
      'SUPPLIER_PURCHASE_ORDER_FETCHED',
    );

    return {
      suppliers: supplierList,
      requirements,
      purchaseOrders: poList,
    };
  });

  app.get('/suppliers/purchase-orders', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { supplierId, status } = (request.query ?? {}) as {
      supplierId?: string;
      status?: string;
    };

    const poList = await app.services.supplier.listPurchaseOrdersForStore({
      storeId,
      supplierId,
      status,
    });

    request.log.info(
      {
        stage: 'SUPPLIER_PURCHASE_ORDER_FETCHED',
        storeId,
        supplierId: supplierId ?? 'all',
        count: poList.length,
      },
      'SUPPLIER_PURCHASE_ORDER_FETCHED',
    );

    return { purchaseOrders: poList };
  });

  app.get('/suppliers/:id', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    const storeId = request.sessionUser!.storeId;
    const [supplier, suppliedProducts] = await Promise.all([
      app.services.supplier.getSupplierDetails({ storeId, supplierId: id }),
      app.services.supplier.getSupplierProducts({ storeId, supplierId: id }),
    ]);
    return { supplier, products: suppliedProducts };
  });

  app.post(
    '/suppliers/purchase-orders',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const parsed = createPoDraftSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid purchase order payload', parsed.error.flatten());
      }
      const draft = await app.services.supplier.createPurchaseOrderDraft({
        storeId: request.sessionUser!.storeId,
        ...parsed.data,
      });
      return { purchaseOrder: draft };
    },
  );

  app.post(
    '/suppliers/purchase-orders/:id/mark-sent',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as { customMessage?: string };
      const res = await app.services.supplier.markReorderSent({
        storeId: request.sessionUser!.storeId,
        purchaseOrderId: id,
        confirmedByUser: true,
        actorId: request.sessionUser!.userId,
        customMessage: body.customMessage,
      });
      return { purchaseOrder: res };
    },
  );

  app.get('/suppliers/purchase-orders/:id', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    return app.services.supplier.getPurchaseOrder({
      storeId: request.sessionUser!.storeId,
      purchaseOrderId: id,
    });
  });

  app.post(
    '/suppliers/purchase-orders/:id/approve',
    { preHandler: [requireAuth] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = supplierApprovalSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid supplier approval payload', parsed.error.flatten());
      }
      return app.services.supplier.approvePurchaseOrder({
        storeId: request.sessionUser!.storeId,
        purchaseOrderId: id,
        supplierId: parsed.data.supplierId,
        items: parsed.data.items,
        actorId: request.sessionUser!.userId,
      });
    },
  );

  app.post(
    '/suppliers/purchase-orders/:id/reject',
    { preHandler: [requireAuth] },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as { reason?: string };
      return app.services.supplier.rejectPurchaseOrder({
        storeId: request.sessionUser!.storeId,
        purchaseOrderId: id,
        reason: body.reason,
        actorId: request.sessionUser!.userId,
      });
    },
  );

  app.post(
    '/suppliers/purchase-orders/:id/receive',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = receivePurchaseOrderSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid goods receipt payload', parsed.error.flatten());
      }
      return app.services.inventory.receivePurchaseOrderItems({
        storeId: request.sessionUser!.storeId,
        purchaseOrderId: id,
        items: parsed.data.items,
        actorId: request.sessionUser!.userId,
      });
    },
  );

  app.post(
    '/suppliers/live-demo',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const body = (request.body ?? {}) as { productId?: string };
      const result = await app.services.reorderAutomation.runLiveDemoReorder({
        storeId: request.sessionUser!.storeId,
        productId: body.productId,
      });
      return { reorder: result };
    },
  );

  app.get('/suppliers/reorder-notifications', { preHandler: [requireAuth] }, async (request) => {
    const notifications = await app.services.supplier.listActiveReorderNotifications({
      storeId: request.sessionUser!.storeId,
    });
    return { notifications };
  });

  app.post(
    '/suppliers/purchase-orders/:id/start-demo',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { id } = request.params as { id: string };
      return app.services.reorderAutomation.startLiveDemoForPurchaseOrder({
        storeId: request.sessionUser!.storeId,
        purchaseOrderId: id,
      });
    },
  );

  app.post(
    '/suppliers/purchase-orders/:id/dismiss-notification',
    { preHandler: [requireAuth] },
    async (request) => {
      const { id } = request.params as { id: string };
      const dismissed = await app.services.supplier.dismissReorderNotification({
        storeId: request.sessionUser!.storeId,
        purchaseOrderId: id,
      });
      return { dismissed };
    },
  );
}
