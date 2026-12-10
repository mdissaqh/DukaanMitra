import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, desc, eq, bills, customers, orders, auditLogs } from '@dukaanmitra/database';
import { SOCKET_EVENTS } from '@dukaanmitra/shared';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { generateInvoicePdfBuffer } from '../services/pdf.service.js';

const markPaidSchema = z.object({
  paymentMethod: z.enum(['cash', 'upi']),
});

export async function orderRoutes(app: FastifyInstance): Promise<void> {
  app.get('/orders', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const { status } = request.query as { status?: string };

    const cond = status
      ? and(eq(orders.storeId, storeId), eq(orders.status, status))
      : eq(orders.storeId, storeId);

    const rows = await app.dbConn.db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        subtotalPaise: orders.subtotalPaise,
        taxPaise: orders.taxPaise,
        discountPaise: orders.discountPaise,
        promoSavingsPaise: orders.promoSavingsPaise,
        totalPaise: orders.totalPaise,
        confirmedAt: orders.confirmedAt,
        createdAt: orders.createdAt,
        customerId: orders.customerId,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(orders)
      .leftJoin(customers, eq(orders.customerId, customers.id))
      .where(cond)
      .orderBy(desc(orders.createdAt))
      .limit(50);

    return { orders: rows };
  });

  app.get('/orders/:id', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    return app.services.billing.getOrderDetails({
      storeId: request.sessionUser!.storeId,
      orderId: id,
    });
  });

  app.get('/bills', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.sessionUser!.storeId;
    const rows = await app.dbConn.db
      .select({
        id: bills.id,
        billNumber: bills.billNumber,
        orderId: bills.orderId,
        subtotalPaise: bills.subtotalPaise,
        taxPaise: bills.taxPaise,
        discountPaise: bills.discountPaise,
        promoSavingsPaise: bills.promoSavingsPaise,
        totalPaise: bills.totalPaise,
        paymentStatus: bills.paymentStatus,
        paymentMethod: bills.paymentMethod,
        issuedAt: bills.issuedAt,
        customerName: customers.name,
      })
      .from(bills)
      .leftJoin(customers, eq(bills.customerId, customers.id))
      .where(eq(bills.storeId, storeId))
      .orderBy(desc(bills.issuedAt))
      .limit(50);

    return { bills: rows };
  });

  app.get('/bills/:id', { preHandler: [requireAuth] }, async (request) => {
    const { id } = request.params as { id: string };
    return app.services.billing.getBill({
      storeId: request.sessionUser!.storeId,
      billId: id,
    });
  });

  app.get('/bills/:id/pdf', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const data = await app.services.billing.getBill({
      storeId: request.sessionUser!.storeId,
      billId: id,
    });

    const pdfBuffer = await generateInvoicePdfBuffer({
      store: data.store ?? {
        name: 'DukaanMitra Store',
        address: null,
        phone: '',
        gstin: null,
      },
      bill: data.bill,
      customer: data.customer,
      items: data.items,
    });

    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="Invoice-${data.bill.billNumber}.pdf"`)
      .send(pdfBuffer);
  });

  app.post(
    '/bills/:id/mark-paid',
    { preHandler: [requireAuth, requireRole('owner', 'manager', 'staff')] },
    async (request) => {
      const { id } = request.params as { id: string };
      const parsed = markPaidSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid payment method', parsed.error.flatten());
      }

      const storeId = request.sessionUser!.storeId;
      const [updated] = await app.dbConn.db
        .update(bills)
        .set({
          paymentStatus: 'paid',
          paymentMethod: parsed.data.paymentMethod,
          updatedAt: new Date(),
        })
        .where(and(eq(bills.id, id), eq(bills.storeId, storeId)))
        .returning();

      if (!updated) throw new NotFoundError('Bill not found');

      await app.dbConn.db.insert(auditLogs).values({
        storeId,
        actorType: request.sessionUser!.role === 'owner' ? 'owner' : 'staff',
        actorId: request.sessionUser!.userId,
        action: 'BILL_MARKED_PAID',
        entityType: 'bill',
        entityId: updated.id,
        metadataJson: { paymentMethod: parsed.data.paymentMethod },
      });

      app.socketService.emitToStore(storeId, SOCKET_EVENTS.DASHBOARD_UPDATED, {
        storeId,
        reason: 'bill_paid',
      });

      return { bill: updated };
    },
  );
}
