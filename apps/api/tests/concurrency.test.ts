import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { io as ioClient } from 'socket.io-client';
import { eq, and, stores, products, inventory } from '@dukaanmitra/database';
import { SOCKET_EVENTS } from '@dukaanmitra/shared';
import { buildApp } from '../src/app.js';

const rootEnvPath = resolve(__dirname, '../../../.env');
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('Concurrency, Socket.IO Auth & Judge Demo Reset', () => {
  let app: FastifyInstance;
  let baseUrl: string;
  let storeId: string;
  let authCookie: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Port bind failed');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const [store] = await app.dbConn.db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);
    storeId = store!.id;

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/demo-login',
      payload: { role: 'owner' },
    });
    authCookie = Array.isArray(loginRes.headers['set-cookie'])
      ? loginRes.headers['set-cookie'][0]!
      : loginRes.headers['set-cookie']!;
  });

  afterAll(async () => {
    await app.close();
  });

  it('prevents overselling under simultaneous checkout attempts (FOR UPDATE locking)', async () => {
    const [prod] = await app.dbConn.db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.sku, 'DM-NOOD-002')))
      .limit(1);
    const productId = prod!.id;

    const [inv] = await app.dbConn.db
      .select()
      .from(inventory)
      .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
      .limit(1);
    const originalQty = inv!.quantityOnHand;

    // Set stock to exactly 3
    await app.services.inventory.adjustInventory({
      storeId,
      productId,
      deltaQuantity: 3 - originalQty,
      reason: 'Concurrency test setup (stock=3)',
      actorId: 'test-runner',
      actorRole: 'owner',
    });

    try {
      const [resA, resB] = await Promise.allSettled([
        app.services.billing.finalizeCheckout({
          storeId,
          items: [{ productId, quantity: 2 }],
          customerConfirmed: true,
          paymentMethod: 'cash',
          idempotencyKey: `conc-a-${randomUUID()}`,
        }),
        app.services.billing.finalizeCheckout({
          storeId,
          items: [{ productId, quantity: 2 }],
          customerConfirmed: true,
          paymentMethod: 'upi',
          idempotencyKey: `conc-b-${randomUUID()}`,
        }),
      ]);

      const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
      const rejected = [resA, resB].filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const [afterInv] = await app.dbConn.db
        .select()
        .from(inventory)
        .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
        .limit(1);
      expect(afterInv!.quantityOnHand).toBe(1);

      // Clean up the winning bill
      const winningBillId = (fulfilled[0] as PromiseFulfilledResult<{ billId: string }>).value.billId;
      await app.services.billing.voidBill({
        storeId,
        billId: winningBillId,
        reason: 'Concurrency test cleanup',
        restoreStock: true,
        actorId: 'test-runner',
        actorRole: 'owner',
      });
    } finally {
      const [curInv] = await app.dbConn.db
        .select()
        .from(inventory)
        .where(and(eq(inventory.storeId, storeId), eq(inventory.productId, productId)))
        .limit(1);
      const diff = originalQty - curInv!.quantityOnHand;
      if (diff !== 0) {
        await app.services.inventory.adjustInventory({
          storeId,
          productId,
          deltaQuantity: diff,
          reason: 'Restore original stock after concurrency test',
          actorId: 'test-runner',
          actorRole: 'owner',
        });
      }
    }
  });

  it('enforces Socket.IO cookie authentication and room join ack', async () => {
    // 1. Unauthenticated connection must fail
    const unauthSocket = ioClient(baseUrl, {
      path: '/socket.io',
      autoConnect: false,
      reconnection: false,
    });

    const unauthError = await new Promise<Error>((resolve) => {
      unauthSocket.on('connect_error', (err) => resolve(err));
      unauthSocket.connect();
    });
    expect(unauthError.message).toContain('Authentication required');
    unauthSocket.close();

    // 2. Authenticated connection succeeds & acks room:join
    const cookieHeader = authCookie.split(';')[0]!;
    const authSocket = ioClient(baseUrl, {
      path: '/socket.io',
      autoConnect: false,
      reconnection: false,
      extraHeaders: { cookie: cookieHeader },
    });

    await new Promise<void>((resolve, reject) => {
      authSocket.on('connect', () => resolve());
      authSocket.on('connect_error', (err) => reject(err));
      authSocket.connect();
    });

    const ack = await new Promise<{ ok: boolean; storeId?: string }>((resolve) => {
      authSocket.emit(SOCKET_EVENTS.ROOM_JOIN, {}, (res: { ok: boolean; storeId?: string }) =>
        resolve(res),
      );
    });
    expect(ack.ok).toBe(true);
    expect(ack.storeId).toBe(storeId);
    authSocket.close();
  });

  it('resets Judge Demo state (Aarav, Hide & Seek=0, Bourbon=25)', async () => {
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/reset',
      headers: { cookie: authCookie },
    });
    expect(resetRes.statusCode).toBe(200);
    const body = resetRes.json();
    expect(body.ok).toBe(true);
    expect(body.customer.name).toBe('Aarav Mehta');
    expect(body.unavailableProduct.stock).toBe(0);
    expect(body.substituteProduct.name).toContain('Bourbon');
    expect(body.substituteProduct.stock).toBe(25);

    const lastBiscuit = await app.services.customer.getLastPurchasedProduct({
      storeId,
      customerId: body.customer.id,
      query: 'biscuit',
    });
    expect(lastBiscuit.found).toBe(true);
    expect(lastBiscuit.bestMatch?.productName).toContain('Hide & Seek');

    const subs = await app.services.inventory.findSubstitutes({
      storeId,
      productId: body.unavailableProduct.id,
      requestedQty: 1,
      customerId: body.customer.id,
    });
    expect(subs.substitutes.some((s) => s.name.includes('Bourbon'))).toBe(true);
  });
});
